import type { ReactNode } from 'react';

export interface FilterChipItem {
  id: string;
  label: string;
  count?: number;
}

export interface FilterBarProps {
  chips?: ReadonlyArray<FilterChipItem>;
  activeChips?: ReadonlyArray<string>;
  onToggleChip?: (id: string) => void;
  trailing?: ReactNode;
  className?: string;
}

export function FilterBar({
  chips = [],
  activeChips = [],
  onToggleChip,
  trailing,
  className = '',
}: FilterBarProps) {
  return (
    <div role="toolbar" aria-label="Filters" className={`flex flex-wrap items-center gap-1.5 ${className}`}>
      {chips.map((c) => {
        const active = activeChips.includes(c.id);
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={active}
            onClick={() => onToggleChip?.(c.id)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors ${
              active
                ? 'border-transparent bg-[var(--cd-cta-bg)] text-[var(--cd-cta-fg)]'
                : 'border-[var(--cd-border)] bg-[var(--cd-surface)] text-[var(--cd-muted)] hover:text-[var(--cd-text)]'
            }`}
          >
            <span>{c.label}</span>
            {typeof c.count === 'number' && <span className="font-mono text-[11px] tabular-nums">{c.count}</span>}
          </button>
        );
      })}
      {trailing && <div className="ml-auto flex items-center gap-2">{trailing}</div>}
    </div>
  );
}
