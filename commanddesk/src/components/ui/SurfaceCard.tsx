import type { ReactNode } from 'react';

export interface SurfaceCardProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function SurfaceCard({
  title,
  subtitle,
  icon,
  actions,
  children,
  className = '',
}: SurfaceCardProps) {
  return (
    <div
      className={`rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 ${className}`.trim()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {icon}
          <div>
            <h3 className="text-[14px] font-semibold text-[var(--cd-text)]">{title}</h3>
            {subtitle ? (
              <p className="text-[11.5px] text-[var(--cd-muted)]">{subtitle}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}
