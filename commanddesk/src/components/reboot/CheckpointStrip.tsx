import type { SopCheckpointCard } from '../../types/domain';

function CheckpointCardItem({
  cp,
  selected,
  onSelect,
  onCapture,
}: {
  cp: SopCheckpointCard;
  selected: boolean;
  onSelect: () => void;
  onCapture: () => void;
}) {
  const borderClass = cp.captured
    ? 'border-emerald-500/70 bg-[var(--cd-surface)]'
    : selected
      ? 'border-[var(--cd-text)] bg-[var(--cd-surface)]'
      : 'border-[var(--cd-border)] bg-[var(--cd-surface)]';

  return (
    <div
      role="button"
      tabIndex={0}
      data-testid={`checkpoint-card-${cp.checkpoint_key}`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onSelect();
      }}
      className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer hover:bg-[var(--cd-hover)] ${borderClass}`}
    >
      <div className="text-[10.5px] font-semibold tracking-wider text-[var(--cd-muted)] uppercase">
        {cp.label}
      </div>
      <div className="mt-1 text-[20px] font-semibold tracking-tight tabular-nums text-[var(--cd-text)]">
        {cp.target_date}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        {cp.captured ? (
          <span className="text-[11.5px] font-medium text-emerald-600 dark:text-emerald-400">
            Captured · {cp.measures_captured} of {cp.measures_total} measures
          </span>
        ) : (
          <>
            <span className="text-[11.5px] text-[var(--cd-muted)]">Not captured yet</span>
            <button
              type="button"
              data-testid={`capture-cp-${cp.checkpoint_key}`}
              onClick={(e) => {
                e.stopPropagation();
                onCapture();
              }}
              className="rounded-md border border-[var(--cd-border)] bg-[var(--cd-hover)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-selected)]"
            >
              Capture
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export function CheckpointStrip({
  checkpoints,
  selectedKey,
  onSelect,
  onCapture,
}: {
  checkpoints: SopCheckpointCard[];
  selectedKey: string;
  onSelect: (key: string) => void;
  onCapture: (key: string) => void;
}) {
  return (
    <section className="space-y-2.5" data-testid="checkpoint-strip">
      <div>
        <h2 className="text-[15px] font-semibold text-[var(--cd-text)]">Checkpoints</h2>
        <p className="text-[12px] text-[var(--cd-muted)]">
          Days count from Day 0 audit. Each checkpoint repeats the same 16 ChatGPT questions (3 runs each), 14 Google searches, and site checks.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {checkpoints.map((cp) => (
          <CheckpointCardItem
            key={cp.id}
            cp={cp}
            selected={cp.checkpoint_key === selectedKey}
            onSelect={() => onSelect(cp.checkpoint_key)}
            onCapture={() => onCapture(cp.checkpoint_key)}
          />
        ))}
      </div>
    </section>
  );
}
