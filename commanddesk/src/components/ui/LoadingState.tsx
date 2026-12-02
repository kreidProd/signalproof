import { getLoadingLabel, type LoadingLabelKey } from '@/config/labels';
import { LOADER_TOKENS, type LoaderSize } from '@/design/tokens';
import { DotmSquare2 } from './dotm-square-2';

export type LoadingVariant = 'page' | 'card' | 'inline';

export interface LoadingStateProps {
  labelKey?: LoadingLabelKey;
  label?: string;
  size?: LoaderSize;
  variant?: LoadingVariant;
  className?: string;
}

const VARIANT_CLASSES: Record<LoadingVariant, string> = {
  page: 'flex h-full min-h-[240px] w-full flex-col items-center justify-center gap-3 p-6 text-[13px] text-[var(--cd-muted)]',
  card: 'flex min-h-[160px] w-full flex-col items-center justify-center gap-2.5 p-6 text-[13px] text-[var(--cd-muted)]',
  inline: 'inline-flex items-center gap-2 text-[12px] text-[var(--cd-muted)]',
};

export function LoadingState({
  labelKey,
  label,
  size = 'md',
  variant = 'card',
  className = '',
}: LoadingStateProps) {
  const spec = LOADER_TOKENS[size];
  const text = getLoadingLabel(labelKey, label);

  return (
    <div
      role="status"
      aria-live="polite"
      className={`${VARIANT_CLASSES[variant]} ${className}`.trim()}
    >
      <DotmSquare2
        size={spec.size}
        dotSize={spec.dotSize}
        speed={spec.speed}
        color="var(--cd-loader-color)"
        aria-hidden="true"
      />
      {text ? <span>{text}</span> : null}
    </div>
  );
}
