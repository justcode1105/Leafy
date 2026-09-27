import { useEffect, useRef, useState } from 'react';
import './styles/AIChatbotScreen.css';
import API_CONFIG from '../config/api.config';
import { t } from '../i18n';

const initialMessages = [
  {
    id: 'welcome',
    sender: 'bot',
    text: 'Hi! I can help with herb care, gardening tips, and plant health questions. Ask me anything about your garden.'
  }
];

export default function AIChatbotScreen({ userName = 'friend', setCurrentScreen, language = 'en' }) {
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(true);
  const bottomRef = useRef(null);

  const promptLabel = t('ask_about_garden', language);
  const backLabel = t('back', language);
  const sendLabel = t('send', language);
  const sendingLabel = t('sending', language);
  const errorLabel = t('chat_error', language);

  const renderMarkdownText = (text) => {
    if (!text) return '';
    const escaped = text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    return escaped
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\n/g, '<br />');
  };

  const welcomeText = t('chat_intro', language);
  const quickPrompts = [
    t('quick_prompt_water', language),
    t('quick_prompt_health', language),
    t('quick_prompt_herb', language),
    t('quick_prompt_growth', language)
  ];

  useEffect(() => {
    setMessages([{ id: 'welcome', sender: 'bot', text: welcomeText }]);
  }, [welcomeText]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const sendMessage = async (textOverride) => {
    const trimmed = (textOverride ?? draft).trim();
    if (!trimmed || isLoading) return;

    setShowSuggestions(false);
    const userMessage = { id: crypto.randomUUID?.() ?? `msg-${Date.now()}`, sender: 'user', text: trimmed };
    setMessages((prev) => [...prev, userMessage]);
    setDraft('');
    setError('');
    setIsLoading(true);

    try {
      const accessToken = localStorage.getItem('leafy_google_access_token') || localStorage.getItem('leafy_auth_token');
      const response = await fetch(`${API_CONFIG.baseURL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
        },
        body: JSON.stringify({
          message: trimmed,
          language,
          userName
        })
      });

      const payload = await response.json();
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.reply || payload?.detail || 'Unable to reach the AI assistant.');
      }

      const botReply = {
        id: crypto.randomUUID?.() ?? `bot-${Date.now()}`,
        sender: 'bot',
        text: payload.reply || 'I can help with that.'
      };

      setMessages((prev) => [...prev, botReply]);
    } catch (err) {
      setError(err.message || 'Something went wrong.');
      setMessages((prev) => [...prev, {
        id: crypto.randomUUID?.() ?? `err-${Date.now()}`,
        sender: 'bot',
        text: errorLabel
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    sendMessage();
  };

  return (
    <div className="ai-chatbot-screen">
      <div className="ai-chatbot-shell">
        <header className="ai-chatbot-header">
          <button className="back-button" type="button" onClick={() => setCurrentScreen('main')}>
            {backLabel}
          </button>
        </header>

        <div className="ai-chatbot-messages">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`chat-bubble ${msg.sender === 'user' ? 'user' : 'bot'}`}
              dangerouslySetInnerHTML={
                msg.sender === 'bot'
                  ? { __html: renderMarkdownText(msg.text) }
                  : undefined
              }
            >
              {msg.sender === 'user' ? msg.text : null}
            </div>
          ))}

          {isLoading && (
            <div className="chat-bubble bot typing-bubble" aria-live="polite">
              <span />
              <span />
              <span />
            </div>
          )}

          {error && <div className="chat-error">{error}</div>}
          <div ref={bottomRef} />
        </div>

        {showSuggestions && (
          <div className="ai-chatbot-suggestions" aria-label="Quick AI prompts">
            {quickPrompts.map((prompt) => (
              <button
                key={prompt}
                type="button"
                className="ai-chatbot-suggestion"
                onClick={() => !isLoading && sendMessage(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}

        <form className="ai-chatbot-form" onSubmit={handleSubmit}>
          <textarea
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={promptLabel}
          />
          <button type="submit" disabled={isLoading || !draft.trim()}>
            {isLoading ? sendingLabel : sendLabel}
          </button>
        </form>
      </div>
    </div>
  );
}
