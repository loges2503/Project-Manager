import { useEffect, useRef, useState } from 'react';
import { sendChatMessage } from '../api/chat.js';

const STARTER_PROMPTS = [
  'List all my projects',
  'Show high priority tasks',
  'What tasks are currently in progress?',
  'Who are the members of this project?',
];

const TOOL_LABELS = {
  list_projects: 'Listed projects',
  list_members: 'Listed members',
  search_tasks: 'Searched tasks',
  create_task: 'Created task',
  update_task: 'Updated task',
};

const FIELD_LABELS = {
  title: 'Title',
  description: 'Description',
  status: 'Status',
  priority: 'Priority',
  dueDate: 'Due date',
  assignee: 'Assignee',
};

function formatChangeValue(field, value) {
  if (value === null || value === undefined || value === '') {
    return 'none';
  }
  if (field === 'status') {
    if (value === 'in_progress') return 'in progress';
    if (value === 'todo') return 'to do';
  }
  return String(value);
}

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ChatPanel({ activeProject, onTasksMutated }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  async function submitPrompt(rawText) {
    const text = rawText.trim();
    if (!text || sending) return;

    const userMessage = {
      id: createMessageId(),
      role: 'user',
      content: text,
    };

    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setInput('');
    setError('');
    setSending(true);

    try {
      const apiMessages = nextMessages.map(({ role, content }) => ({ role, content }));
      const data = await sendChatMessage({
        messages: apiMessages,
        projectId: activeProject?.id || undefined,
      });

      const assistantMessage = {
        id: createMessageId(),
        role: 'assistant',
        content: data.reply,
        toolActions: Array.isArray(data.toolActions) ? data.toolActions : [],
      };

      setMessages((prev) => [...prev, assistantMessage]);

      if (data.tasksMutated && onTasksMutated) {
        onTasksMutated();
      }
    } catch (err) {
      setError(err.message || 'Could not reach the AI assistant.');
      // Restore the user prompt so they can retry without retyping
      setMessages(messages);
      setInput(text);
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    submitPrompt(input);
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitPrompt(input);
    }
  }

  function handleClearChat() {
    setMessages([]);
    setError('');
    setInput('');
  }

  return (
    <section className="planner-card chat-shell" aria-label="AI task assistant">
      <div className="planner-card-header chat-header">
        <div>
          <p className="planner-eyebrow">MCP-Powered Assistant</p>
          <h1>Task Assistant Chat</h1>
          <p className="muted-text" style={{ marginBottom: 0 }}>
            {activeProject ? (
              <>
                Active project context: <strong>{activeProject.name}</strong> (you can still ask
                about any project you belong to).
              </>
            ) : (
              'Ask about any project or task you have access to. No delete actions are allowed.'
            )}
          </p>
        </div>

        <div className="header-actions">
          {messages.length > 0 && (
            <button
              type="button"
              className="btn-secondary"
              onClick={handleClearChat}
              disabled={sending}
            >
              New chat
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="banner-error" role="alert">
          {error}
        </div>
      )}

      <div className="chat-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <h2>Try asking something</h2>
            <p className="muted-text">
              Your login token is forwarded automatically to the MCP server, so every action stays
              scoped to your projects.
            </p>
            <div className="chat-starters">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="chat-starter-chip"
                  onClick={() => submitPrompt(prompt)}
                  disabled={sending}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message) => {
            const isUser = message.role === 'user';
            const toolActions = Array.isArray(message.toolActions) ? message.toolActions : [];

            return (
              <div
                key={message.id}
                className={`chat-row ${isUser ? 'chat-row-user' : 'chat-row-assistant'}`}
              >
                <div className={`chat-bubble ${isUser ? 'chat-bubble-user' : 'chat-bubble-ai'}`}>
                  <div className="chat-bubble-role">{isUser ? 'You' : 'Assistant'}</div>
                  <div className="chat-bubble-text">{message.content}</div>

                  {toolActions.length > 0 && (
                    <div className="chat-tools-block">
                      <div className="chat-tool-tags">
                        {toolActions.map((action, index) => (
                          <span
                            key={`${message.id}-tool-${index}`}
                            className={`chat-tool-tag ${action.isError ? 'chat-tool-tag-error' : ''}`}
                            title={action.error || action.tool}
                          >
                            {TOOL_LABELS[action.tool] || action.tool}
                            {typeof action.count === 'number' ? ` (${action.count})` : ''}
                            {action.isError ? ' — failed' : ''}
                          </span>
                        ))}
                      </div>

                      {toolActions.map((action, index) => {
                        if (action.isError) return null;

                        if (action.action === 'updated' && Array.isArray(action.changes) && action.changes.length > 0) {
                          return (
                            <div key={`${message.id}-diff-${index}`} className="chat-change-card">
                              <div className="chat-change-title">
                                Updated: <strong>{action.task?.title}</strong>
                              </div>
                              <ul className="chat-change-list">
                                {action.changes.map((change, changeIndex) => (
                                  <li key={`${change.field}-${changeIndex}`}>
                                    <span className="chat-change-field">
                                      {FIELD_LABELS[change.field] || change.field}:
                                    </span>{' '}
                                    <span className="chat-change-from">
                                      {formatChangeValue(change.field, change.from)}
                                    </span>{' '}
                                    →{' '}
                                    <span className="chat-change-to">
                                      {formatChangeValue(change.field, change.to)}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        }

                        if (action.action === 'created' && action.task) {
                          return (
                            <div key={`${message.id}-created-${index}`} className="chat-change-card">
                              <div className="chat-change-title">
                                Created: <strong>{action.task.title}</strong>
                                {action.task.projectName ? ` in ${action.task.projectName}` : ''}
                              </div>
                              <div className="chat-change-meta">
                                Status: {formatChangeValue('status', action.task.status)} · Priority:{' '}
                                {action.task.priority}
                                {action.task.assigneeName ? ` · Assignee: ${action.task.assigneeName}` : ''}
                                {action.task.dueDate ? ` · Due: ${action.task.dueDate}` : ''}
                              </div>
                            </div>
                          );
                        }

                        return null;
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="chat-row chat-row-assistant">
            <div className="chat-bubble chat-bubble-ai chat-bubble-loading">
              <div className="chat-bubble-role">Assistant</div>
              <div className="chat-bubble-text">Thinking and checking your projects...</div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      <form className="chat-composer" onSubmit={handleSubmit}>
        <label htmlFor="chat-input" className="sr-only">
          Ask the assistant about your projects or tasks
        </label>
        <textarea
          id="chat-input"
          className="input chat-input"
          rows={2}
          placeholder="Ask to list, search, create, or update tasks... (Enter to send, Shift+Enter for new line)"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
          maxLength={2000}
        />
        <button type="submit" className="btn chat-send-btn" disabled={sending || !input.trim()}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </section>
  );
}
