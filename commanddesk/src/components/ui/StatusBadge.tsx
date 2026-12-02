import { getStatusLabel } from '@/config/labels';
import { resolveStatusTone, STATUS_TONES, type StatusTone } from '@/design/tokens';

export interface StatusBadgeProps {
  code: string;
  label?: string;
  tone?: StatusTone;
  className?: string;
}

export function StatusBadge({ code, label, tone, className = '' }: StatusBadgeProps) {
  const resolved = resolveStatusTone(code, tone);
  const style = STATUS_TONES[resolved];
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${className}`.trim()}
      style={{ backgroundColor: style.bg, color: style.fg }}
    >
      {label ?? getStatusLabel(code)}
    </span>
  );
}
