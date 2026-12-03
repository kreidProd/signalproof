import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';

export interface SetupStatusRowProps {
  label: string;
  value?: string | null;
  hint: string;
  placeholder?: string;
  onSave?: (nextValue: string) => void;
}

export function SetupStatusRow({
  label,
  value,
  hint,
  placeholder = 'Enter ID or URL...',
  onSave,
}: SetupStatusRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const configured = Boolean(value && value.trim().length > 0);

  const commit = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSave?.(trimmed);
    setEditing(false);
  };

  return (
    <div className="px-4 py-2">
      <div className="flex min-h-[32px] items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {configured ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--cd-emerald-fg)]" strokeWidth={1.75} />
          ) : (
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[var(--cd-amber-fg)]" />
          )}
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium text-[var(--cd-text)]">{label}</div>
            <div className="truncate text-[11.5px] text-[var(--cd-muted)]">
              {configured ? <span className="font-mono">{value}</span> : hint}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setDraft(value ?? '');
            setEditing((v) => !v);
          }}
          className={`inline-flex h-7 shrink-0 items-center rounded-md px-2.5 text-[12px] font-medium ${
            configured
              ? 'border border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-text)] hover:bg-[var(--cd-hover)]'
              : 'bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)] hover:opacity-90'
          }`}
        >
          {configured ? 'Edit' : 'Configure'}
        </button>
      </div>

      {editing && (
        <div className="mt-2 flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
            }}
            placeholder={placeholder}
            className="h-8 flex-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2.5 text-[12px] text-[var(--cd-text)]"
          />
          <button
            type="button"
            onClick={commit}
            className="inline-flex h-8 items-center rounded-md bg-[var(--cd-cta-bg)] px-3 text-[12px] font-medium text-[var(--cd-cta-fg)]"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="inline-flex h-8 items-center rounded-md border border-[var(--cd-border)] px-2.5 text-[12px]"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
