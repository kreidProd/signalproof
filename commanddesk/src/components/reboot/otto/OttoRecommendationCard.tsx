import { useState, type ReactNode } from 'react';

export type RecommendationOption = {
  key: string;
  body: ReactNode;
  short: string;
  signal: number;
  tone: string;
  label: string;
  cta: string;
};

function Meter({ signal, tone }: { signal: number; tone: string }) {
  return (
    <span className="flex items-end gap-0.5">
      {[0, 1, 2].map((bar) => (
        <span
          key={bar}
          className="w-1 rounded-full transition-colors duration-300"
          style={{ height: 10, background: bar < signal ? tone : 'var(--cd-border-strong)' }}
        />
      ))}
    </span>
  );
}

export function OttoRecommendationCard({
  title = 'Want Otto to execute this?',
  options,
  onAccept,
}: {
  title?: string;
  options: RecommendationOption[];
  onAccept?: (key: string) => void;
}) {
  const [selected, setSelected] = useState(0);
  const [open, setOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);

  const active = options[selected] ?? options[0];
  if (!active) return null;
  const others = options.map((o, i) => ({ o, i })).filter(({ i }) => i !== selected);

  return (
    <div className="w-full overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)]">
      <div className="p-3.5">
        <span className="text-[13px] font-medium text-[var(--cd-text)]">{title}</span>
        <p key={active.key} className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--cd-muted)]">
          {active.body}
        </p>
      </div>

      {open && others.length > 0 && (
        <div className="border-t border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 py-2">
          <p className="px-1.5 pb-1 text-[11px] font-medium text-[var(--cd-muted)]">Other options</p>
          {others.map(({ o, i }) => (
            <button
              key={o.key}
              type="button"
              onClick={() => {
                setSelected(i);
                setAccepted(false);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--cd-hover)]"
            >
              <Meter signal={o.signal} tone={o.tone} />
              <span className="min-w-0 flex-1 truncate text-[12.5px] text-[var(--cd-text)]">{o.short}</span>
              <span className="shrink-0 text-[11px] text-[var(--cd-muted)]">{o.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3.5 py-2.5">
        <span className="flex items-center gap-2">
          <Meter signal={active.signal} tone={active.tone} />
          <span className="text-[12px] font-medium text-[var(--cd-muted)]">{active.label}</span>
        </span>
        <span className="flex items-center gap-2">
          {others.length > 0 && (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="inline-flex h-7 items-center rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2.5 text-[12px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
            >
              Alternatives
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAccepted(true);
              onAccept?.(active.key);
            }}
            className="inline-flex h-7 items-center rounded-md px-3 text-[12px] font-medium text-white hover:opacity-90"
            style={{ backgroundColor: accepted ? 'var(--cd-emerald-fg)' : 'var(--cd-accent)' }}
          >
            {accepted ? 'Accepted' : active.cta}
          </button>
        </span>
      </div>
    </div>
  );
}
