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

// Lightweight, XSS-safe inline Markdown renderer (**bold**, *italic*, `code`)
function renderInlineMarkdown(text, keyPrefix) {
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*(?!\s)[^*\n]+(?<!\s)\*)/g);
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return <strong key={key}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={key} className="chat-md-code">
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      return <em key={key}>{token.slice(1, -1)}</em>;
    }
    return token;
  });
}

// Renders structured assistant replies cleanly without raw Markdown symbols
function FormattedMessage({ content }) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const headingMatch = line.match(/^#{1,3}\s+(.*)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${i}`} className="chat-md-heading">
          {renderInlineMarkdown(headingMatch[1].trim(), `h-${i}`)}
        </p>
      );
      i += 1;
      continue;
    }

    const bulletMatch = line.match(/^(\s*)[*-]\s+(.*)$/);
    if (bulletMatch) {
      const items = [];
      const baseIndent = bulletMatch[1].length;

      while (i < lines.length) {
        const match = lines[i].match(/^(\s*)[*-]\s+(.*)$/);
        if (!match) break;

        const indent = match[1].length;
        const text = match[2].trim();

        if (indent > baseIndent && items.length > 0) {
          items[items.length - 1].subItems.push({ text, key: i });
        } else {
          items.push({ text, key: i, subItems: [] });
        }
        i += 1;
      }

      blocks.push(
        <ul key={`ul-${blocks.length}`} className="chat-md-list">
          {items.map((item) => (
            <li key={`li-${item.key}`}>
              {renderInlineMarkdown(item.text, `li-${item.key}`)}
              {item.subItems.length > 0 && (
                <ul className="chat-md-sublist">
                  {item.subItems.map((sub) => (
                    <li key={`sub-${sub.key}`}>
                      {renderInlineMarkdown(sub.text, `sub-${sub.key}`)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    const orderedMatch = line.match(/^(\s*)\d+\.\s+(.*)$/);
    if (orderedMatch) {
      const items = [];
      while (i < lines.length) {
        const match = lines[i].match(/^(\s*)\d+\.\s+(.*)$/);
        if (!match) break;
        items.push({ text: match[2].trim(), key: i });
        i += 1;
      }

      blocks.push(
        <ol key={`ol-${blocks.length}`} className="chat-md-ordered">
          {items.map((item) => (
            <li key={`oli-${item.key}`}>
              {renderInlineMarkdown(item.text, `oli-${item.key}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    const paragraphLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !/^(\s*)[*-]\s+/.test(lines[i]) &&
      !/^(\s*)\d+\.\s+/.test(lines[i])
    ) {
      paragraphLines.push(lines[i]);
      i += 1;
    }

    blocks.push(
      <p key={`p-${blocks.length}`} className="chat-md-paragraph">
        {paragraphLines.map((pLine, idx) => (
          <span key={`pl-${idx}`}>
            {idx > 0 && <br />}
            {renderInlineMarkdown(pLine, `p-${blocks.length}-${idx}`)}
          </span>
        ))}
      </p>
    );
  }

  return <div className="chat-md">{blocks}</div>;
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
                  <div className="chat-bubble-text">
                    {isUser ? message.content : <FormattedMessage content={message.content} />}
                  </div>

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
