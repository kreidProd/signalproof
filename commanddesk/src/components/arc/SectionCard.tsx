import type { ReactNode } from 'react';

export interface SectionCardProps {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  flush?: boolean;
  className?: string;
  children?: ReactNode;
}

export function SectionCard({
  title,
  description,
  actions,
  footer,
  flush = false,
  className = '',
  children,
}: SectionCardProps) {
  return (
    <section
      className={`overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] shadow-[var(--cd-shadow-card)] ${className}`}
    >
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 border-b border-[var(--cd-border)] px-4 py-2.5">
          <div className="min-w-0">
            {title && <h2 className="text-[13.5px] font-semibold text-[var(--cd-text)]">{title}</h2>}
            {description && <p className="text-[12px] text-[var(--cd-muted)]">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={flush ? undefined : 'p-4'}>{children}</div>
      {footer && <footer className="border-t border-[var(--cd-border)] px-4 py-2.5">{footer}</footer>}
    </section>
  );
}
