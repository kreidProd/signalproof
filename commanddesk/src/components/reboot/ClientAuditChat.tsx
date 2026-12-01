import { Send } from 'lucide-react';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ClientChatMessage } from '../../types/domain';

const QUICK_PROMPTS = [
  'Audit it — healthy or behind?',
  'Did you set up the Zoom?',
  'What are we missing?',
  'How do headlines & keywords look?',
  'Check GA4 & Clarity',
];

export function ClientAuditChat({
  messages,
  onSend,
}: {
  messages: ClientChatMessage[];
  onSend: (msg: string) => void;
}) {
  const [draft, setDraft] = useState('');

  function submit(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setDraft('');
  }

  return (
    <aside
      data-testid="client-audit-chat"
      className="flex h-full w-full flex-col rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] lg:w-[340px] lg:shrink-0"
    >
      <div className="border-b border-[var(--cd-border)] px-4 py-3">
        <div className="text-[13.5px] font-semibold text-[var(--cd-text)]">Audit & Ops Chat</div>
        <div className="text-[11.5px] text-[var(--cd-muted)]">
          Ask about Zoom, missing items, pacing, headlines, keywords, GA4, or Clarity.
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b border-[var(--cd-border)] px-3 py-2.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => submit(q)}
            className="rounded-md border border-[var(--cd-border)] bg-[var(--cd-hover)] px-2 py-1 text-[11px] text-[var(--cd-text)] hover:bg-[var(--cd-selected)]"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <div className="text-[12px] text-[var(--cd-muted)]">
            Click a quick audit prompt above or ask a question below.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              data-testid={`chat-msg-${m.role}`}
              className={`rounded-lg px-3 py-2 text-[12.5px] leading-relaxed ${
                m.role === 'user'
                  ? 'ml-6 bg-[var(--cd-selected)] text-[var(--cd-text)]'
                  : 'mr-2 border border-[var(--cd-border)] bg-[var(--cd-hover)] text-[var(--cd-text)]'
              }`}
            >
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.body_md}</ReactMarkdown>
            </div>
          ))
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit(draft);
        }}
        className="flex items-center gap-2 border-t border-[var(--cd-border)] p-3"
      >
        <input
          type="text"
          data-testid="client-chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Ask about Zoom, health, missing..."
          className="flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2.5 py-1.5 text-[12.5px] text-[var(--cd-text)] outline-none"
        />
        <button
          type="submit"
          data-testid="client-chat-send"
          className="cd-btn-primary flex h-8 w-8 items-center justify-center !px-0"
          aria-label="Send audit question"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </aside>
  );
}
