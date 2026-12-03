import { Globe, Shuffle } from 'lucide-react';
import { useState } from 'react';

export interface GoogleAdPreviewProps {
  brandName: string;
  displayUrl: string;
  headlines: string[];
  descriptions: string[];
  campaign: string;
  adGroup: string;
  strength?: string;
  status?: string;
}

export function GoogleAdPreviewCard({
  brandName,
  displayUrl,
  headlines,
  descriptions,
  campaign,
  adGroup,
  strength = 'Good',
  status = 'Enabled',
}: GoogleAdPreviewProps) {
  const [offset, setOffset] = useState(0);
  const count = headlines.length;
  const shown = [0, 1, 2]
    .map((i) => (count > 0 ? headlines[(offset + i) % count] : ''))
    .filter(Boolean);

  return (
    <div className="rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 shadow-[var(--cd-shadow-card)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold tracking-tight text-[var(--cd-text)]">Sponsored</span>
        <div className="flex items-center gap-1.5">
          <span
            className="rounded-full border px-2 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: 'color-mix(in srgb, var(--cd-emerald-fg) 25%, transparent)',
              backgroundColor: 'var(--cd-emerald-bg)',
              color: 'var(--cd-emerald-fg)',
            }}
          >
            {strength}
          </span>
          <span className="rounded-full border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2 py-0.5 text-[11px] font-medium text-[var(--cd-muted)]">
            {status}
          </span>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--cd-border)] bg-[var(--cd-canvas)] text-[var(--cd-muted)]">
          <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate text-[12px] font-medium text-[var(--cd-text)]">{brandName}</div>
          <div className="truncate text-[11px] text-[var(--cd-muted)]">{displayUrl}</div>
        </div>
      </div>

      <div className="mt-2 text-[15.5px] font-medium leading-snug text-[#1a0dab] dark:text-[#8ab4f8]">
        {shown.join(' | ')}
      </div>

      <p className="mt-1.5 text-[12.5px] leading-relaxed text-[var(--cd-muted)]">
        {descriptions.slice(0, 2).join(' ')}
      </p>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--cd-border)] pt-2.5 text-[11.5px] text-[var(--cd-muted)]">
        <span className="truncate">
          {campaign} · {adGroup}
        </span>
        {count > 3 && (
          <button
            type="button"
            onClick={() => setOffset((v) => (v + 1) % count)}
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-[var(--cd-border)] bg-[var(--cd-surface)] px-2 text-[11px] font-medium text-[var(--cd-text)] hover:bg-[var(--cd-hover)]"
          >
            <Shuffle className="h-3 w-3" />
            Next combo
          </button>
        )}
      </div>
    </div>
  );
}
