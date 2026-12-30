import { useEffect, useRef, useState } from 'react';
import { sendChatMessage } from '../api/chat.js';

const STARTER_PROMPTS = [
  'List all my projects',
  'Show high priority tasks',
  'What tasks are currently in progress?',
  'Who are the members of this project?',
];

const VOICE_REPLIES_STORAGE_KEY = 'pma_voice_replies';

function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function canUseSpeechSynthesis() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

// Converts formatted Markdown replies into smooth, natural text for speech synthesis
function stripMarkdownForSpeech(text) {
  return String(text || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^#{1,3}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/->|→/g, ' to ')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function getVoiceErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was blocked. Allow microphone access in your browser address bar and try again.';
    case 'no-speech':
      return 'No speech was detected. Click the mic and try speaking again.';
    case 'audio-capture':
      return 'No microphone was found. Check that a mic is connected and enabled.';
    case 'network':
      return 'Voice recognition hit a network issue. Please try again.';
    default:
      return 'Voice input stopped unexpectedly. Please try again.';
  }
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21" />
      <line x1="8.5" y1="21" x2="15.5" y2="21" />
    </svg>
  );
}

function SpeakerIcon({ active }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      {active ? (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M19 5a9 9 0 0 1 0 14" />
        </>
      ) : (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      )}
    </svg>
  );
}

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
  const [isListening, setIsListening] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState(null);
  const [voiceReplies, setVoiceReplies] = useState(() => {
    try {
      return window.localStorage.getItem(VOICE_REPLIES_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const transcriptRef = useRef('');
  const manualStopRef = useRef(false);
  const submitPromptRef = useRef(null);

  const sttSupported = Boolean(getSpeechRecognitionConstructor());
  const ttsSupported = canUseSpeechSynthesis();

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VOICE_REPLIES_STORAGE_KEY, String(voiceReplies));
    } catch {
      // Ignore storage failures
    }
  }, [voiceReplies]);

  // Clean up mic recognition and speech output when leaving the chat tab
  useEffect(() => {
    return () => {
      manualStopRef.current = true;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // Ignore abort errors on unmount
        }
        recognitionRef.current = null;
      }
      if (canUseSpeechSynthesis()) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function stopSpeaking() {
    if (canUseSpeechSynthesis()) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  }

  function speakText(text, messageId) {
    if (!ttsSupported) return;
    const spoken = stripMarkdownForSpeech(text);
    if (!spoken) return;

    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(spoken);
    utterance.lang = 'en-US';
    utterance.rate = 1.03;
    utterance.pitch = 1;

    utterance.onstart = () => setSpeakingMessageId(messageId);
    utterance.onend = () => setSpeakingMessageId(null);
    utterance.onerror = () => setSpeakingMessageId(null);

    window.speechSynthesis.speak(utterance);
  }

  function handleToggleSpeakMessage(message) {
    if (speakingMessageId === message.id) {
      stopSpeaking();
    } else {
      speakText(message.content, message.id);
    }
  }

  function handleToggleVoiceReplies() {
    setVoiceReplies((prev) => {
      const next = !prev;
      if (!next) {
        stopSpeaking();
      }
      return next;
    });
  }

  function stopListening() {
    if (!recognitionRef.current) return;
    manualStopRef.current = true;
    try {
      recognitionRef.current.stop();
    } catch {
      setIsListening(false);
    }
  }

  function handleToggleVoiceInput() {
    if (sending) return;
    if (isListening) {
      stopListening();
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    stopSpeaking();
    setError('');
    transcriptRef.current = '';
    manualStopRef.current = false;

    const recognition = new SpeechRecognitionCtor();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      let finalText = '';
      let interimText = '';

      for (let i = 0; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalText += `${chunk} `;
        } else {
          interimText += chunk;
        }
      }

      const combined = `${finalText}${interimText}`.trim();
      transcriptRef.current = combined;
      setInput(combined);
    };

    recognition.onerror = (event) => {
      if (event.error === 'aborted' && manualStopRef.current) {
        return;
      }
      setError(getVoiceErrorMessage(event.error));
      transcriptRef.current = '';
    };

    recognition.onend = () => {
      setIsListening(false);
      recognitionRef.current = null;
      const spokenText = transcriptRef.current.trim();
      const wasManualStop = manualStopRef.current;
      transcriptRef.current = '';
      manualStopRef.current = false;

      // Auto-send when the user finishes speaking; if they clicked Stop manually, keep text for editing
      if (spokenText && !wasManualStop && submitPromptRef.current) {
        submitPromptRef.current(spokenText);
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setError('Could not start the microphone. Please try again.');
    }
  }

  async function submitPrompt(rawText) {
    const text = rawText.trim();
    if (!text || sending) return;

    if (isListening) {
      stopListening();
    }
    stopSpeaking();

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

      if (voiceReplies && ttsSupported) {
        speakText(assistantMessage.content, assistantMessage.id);
      }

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

  // Keep latest submitPrompt available to SpeechRecognition callbacks
  useEffect(() => {
    submitPromptRef.current = submitPrompt;
  });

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
    if (isListening) {
      stopListening();
    }
    stopSpeaking();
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
          {ttsSupported && (
            <button
              type="button"
              className={`btn-secondary chat-voice-toggle ${voiceReplies ? 'chat-voice-toggle-on' : ''}`}
              onClick={handleToggleVoiceReplies}
              aria-pressed={voiceReplies}
              title={voiceReplies ? 'Turn off spoken assistant replies' : 'Read assistant replies aloud'}
            >
              <SpeakerIcon active={voiceReplies} />
              <span>{voiceReplies ? 'Voice on' : 'Voice off'}</span>
            </button>
          )}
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
                  <div className="chat-bubble-header">
                    <div className="chat-bubble-role">{isUser ? 'You' : 'Assistant'}</div>
                    {!isUser && ttsSupported && (
                      <button
                        type="button"
                        className="chat-speak-btn"
                        onClick={() => handleToggleSpeakMessage(message)}
                        aria-label={speakingMessageId === message.id ? 'Stop speaking' : 'Listen to reply'}
                        title={speakingMessageId === message.id ? 'Stop speaking' : 'Listen to reply'}
                      >
                        <SpeakerIcon active={speakingMessageId !== message.id} />
                        <span>{speakingMessageId === message.id ? 'Stop' : 'Listen'}</span>
                      </button>
                    )}
                  </div>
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

      {isListening && (
        <div className="chat-listening-bar" role="status" aria-live="polite">
          <span className="chat-listening-dot" aria-hidden="true" />
          Listening… speak your task command (pausing sends automatically, or click Stop to edit).
        </div>
      )}

      <form className="chat-composer" onSubmit={handleSubmit}>
        <label htmlFor="chat-input" className="sr-only">
          Ask the assistant about your projects or tasks
        </label>
        <textarea
          id="chat-input"
          className="input chat-input"
          rows={2}
          placeholder={
            sttSupported
              ? 'Type or click the mic to speak (e.g., "Set this task to high priority")...'
              : 'Ask to list, search, create, or update tasks... (Enter to send, Shift+Enter for new line)'
          }
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={sending}
          maxLength={2000}
        />
        {sttSupported && (
          <button
            type="button"
            className={`btn-secondary chat-mic-btn ${isListening ? 'chat-mic-btn-active' : ''}`}
            onClick={handleToggleVoiceInput}
            disabled={sending}
            aria-label={isListening ? 'Stop voice input' : 'Start voice input'}
            aria-pressed={isListening}
            title={isListening ? 'Stop listening and keep text' : 'Speak your command'}
          >
            <MicIcon />
            <span>{isListening ? 'Stop' : 'Speak'}</span>
          </button>
        )}
        <button type="submit" className="btn chat-send-btn" disabled={sending || !input.trim()}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </form>
    </section>
  );
}
