import type { ReactNode } from 'react';

export interface KeyValueItem {
  label: string;
  value: ReactNode;
  strong?: boolean;
}

export function KeyValueList({ items, className = '' }: { items: ReadonlyArray<KeyValueItem>; className?: string }) {
  return (
    <dl className={`divide-y divide-[var(--cd-border)] ${className}`}>
      {items.map((it) => (
        <div key={it.label} className="flex items-baseline justify-between gap-4 py-2 text-[12.5px]">
          <dt className="text-[var(--cd-muted)]">{it.label}</dt>
          <dd className={`text-right font-mono tabular-nums text-[var(--cd-text)] ${it.strong ? 'font-semibold' : ''}`}>
            {it.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
