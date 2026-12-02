import { MessageSquare, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';

function OpsChatDrawer({
  clients,
  activeKey,
  onSelectClient,
  onClose,
}: {
  clients: { client_id: string; display_name: string }[];
  activeKey: string | null;
  onSelectClient: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState('');
  const profile = useCommandStore((s) => s.clientProfile);
  const sendChat = useCommandStore((s) => s.sendClientChat);
  const messages = profile?.chat_history ?? [];

  const handleSend = () => {
    const msg = draft.trim();
    if (!msg || !activeKey) return;
    setDraft('');
    void sendChat(activeKey, msg);
  };

  return (
    <div
      data-testid="persistent-ops-chat-drawer"
      className="fixed bottom-28 left-4 z-50 flex h-[440px] w-[360px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--cd-border)] px-4 py-3">
        <select
          value={activeKey ?? ''}
          onChange={(e) => onSelectClient(e.target.value)}
          className="h-8 flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-2.5 text-[12.5px] font-medium text-[var(--cd-text)]"
        >
          {clients.map((c) => (
            <option key={c.client_id} value={c.client_id}>
              {c.display_name}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={onClose}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--cd-muted)] hover:bg-[var(--cd-hover)]"
          aria-label="Close Ops Chat"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-[12.5px]">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl px-3 py-2 ${
              m.role === 'user'
                ? 'ml-8 bg-[var(--cd-text)] text-[var(--cd-surface)]'
                : 'mr-4 border border-[var(--cd-border)] bg-[var(--cd-bg)] text-[var(--cd-text)]'
            }`}
          >
            {m.body_md}
          </div>
        ))}
        {messages.length === 0 && (
          <div className="py-8 text-center text-[12px] text-[var(--cd-muted)]">
            Ask Ops Chat about client status, SOP gates, or blockers.
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 border-t border-[var(--cd-border)] p-3">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSend();
          }}
          placeholder="Ask Ops Chat..."
          className="h-9 flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-bg)] px-3 text-[13px] text-[var(--cd-text)]"
        />
        <button
          type="button"
          onClick={handleSend}
          className="inline-flex h-9 items-center rounded-lg bg-[var(--cd-text)] px-3.5 text-[13px] font-semibold text-[var(--cd-surface)] hover:opacity-90"
        >
          Send
        </button>
      </div>
    </div>
  );
}

export function PersistentOpsChat() {
  const [open, setOpen] = useState(false);
  const overview = useCommandStore((s) => s.rebootOverview);
  const selectedClient = useCommandStore((s) => s.selectedRebootClient);
  const selectClient = useCommandStore((s) => s.selectRebootClient);
  const profileId = useCommandStore((s) => s.clientProfile?.client.client_id);
  const loadProfile = useCommandStore((s) => s.loadClientProfile);

  const clients = overview?.clients ?? [];
  const activeKey = selectedClient ?? clients[0]?.client_id ?? null;

  useEffect(() => {
    if (open && activeKey && profileId !== activeKey) {
      void loadProfile(activeKey);
    }
  }, [open, activeKey, profileId, loadProfile]);

  return (
    <>
      <button
        type="button"
        data-testid="persistent-ops-chat-btn"
        onClick={() => setOpen((v) => !v)}
        className="fixed bottom-14 left-4 z-40 inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[var(--cd-text)] px-4 text-[13px] font-semibold text-[var(--cd-surface)] shadow-lg hover:opacity-95 md:w-[220px]"
      >
        <MessageSquare className="h-4 w-4" />
        Ops Chat
      </button>

      {open && (
        <OpsChatDrawer
          clients={clients}
          activeKey={activeKey}
          onSelectClient={(id) => {
            selectClient(id);
            void loadProfile(id);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
