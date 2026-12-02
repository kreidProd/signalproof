import { X, Zap } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useCommandStore } from '../../store/useCommandStore';
import { OttoRecommendationCard } from './otto/OttoRecommendationCard';

const QUICK_PROMPTS = ["What's blocked?", 'Run Ads SOP', 'Check Clarity'];

function OttoDrawer({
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
  const approvalsPayload = useCommandStore((s) => s.rebootApprovals);
  const decideApproval = useCommandStore((s) => s.decideRebootApproval);
  const sendChat = useCommandStore((s) => s.sendClientChat);
  const messages = profile?.chat_history ?? [];
  const pendingForClient = (approvalsPayload?.approvals ?? []).find(
    (a) => a.ui_state === 'Needs Kendall' && (!activeKey || a.client_key === activeKey),
  );

  const sendText = (text: string) => {
    const msg = text.trim();
    if (!msg || !activeKey) return;
    setDraft('');
    void sendChat(activeKey, msg);
  };

  return (
    <div
      data-testid="persistent-ops-chat-drawer"
      className="fixed bottom-20 right-6 z-50 flex h-[520px] w-[420px] max-w-[calc(100vw-2rem)] flex-col rounded-2xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-2xl"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--cd-border)] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[var(--cd-accent)] text-[11px] font-semibold text-white">
            O
          </span>
          <span className="text-[13.5px] font-semibold text-[var(--cd-text)]">Otto</span>
        </div>
        <select
          value={activeKey ?? ''}
          onChange={(e) => onSelectClient(e.target.value)}
          className="h-8 flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2.5 text-[12.5px] font-medium text-[var(--cd-text)]"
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
          aria-label="Close Otto"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-[12.5px]">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl px-3 py-2 ${
              m.role === 'user'
                ? 'ml-10 bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]'
                : 'mr-4 border border-[var(--cd-border)] bg-[var(--cd-canvas)] text-[var(--cd-text)]'
            }`}
          >
            {m.body_md}
          </div>
        ))}
        {messages.length === 0 && (
          <div className="py-6 text-center text-[12px] text-[var(--cd-muted)]">
            Ask Otto about client pacing, SOP gates, or blockers.
          </div>
        )}
        {pendingForClient && (
          <OttoRecommendationCard
            title="Pending Kendall approval"
            options={[
              {
                key: 'approve',
                body: pendingForClient.explanation,
                short: pendingForClient.explanation,
                signal: 3,
                tone: 'var(--cd-emerald-fg)',
                label: 'High confidence',
                cta: 'Approve',
              },
              {
                key: 'decline',
                body: 'Hold this change and keep current settings.',
                short: 'Decline & keep current settings',
                signal: 1,
                tone: 'var(--cd-amber-fg)',
                label: 'Hold',
                cta: 'Decline',
              },
            ]}
            onAccept={(key) => {
              void decideApproval(pendingForClient.id, pendingForClient.action_hash, key === 'approve' ? 'approve' : 'decline');
            }}
          />
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--cd-border)] p-3">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendText(q)}
              className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[11.5px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              {q}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') sendText(draft);
            }}
            placeholder="Ask Otto..."
            className="h-9 flex-1 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 text-[13px] text-[var(--cd-text)]"
          />
          <button
            type="button"
            onClick={() => sendText(draft)}
            className="inline-flex h-9 items-center rounded-lg bg-[var(--cd-accent)] px-3.5 text-[13px] font-medium text-white hover:opacity-90"
          >
            Send
          </button>
        </div>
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
        className="fixed bottom-3 right-6 z-40 inline-flex h-10 items-center gap-2 rounded-full bg-[var(--cd-accent)] px-4 text-[13px] font-semibold text-white shadow-lg hover:opacity-95"
      >
        <Zap className="h-4 w-4" strokeWidth={1.75} />
        Otto
      </button>

      {open && (
        <OttoDrawer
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
