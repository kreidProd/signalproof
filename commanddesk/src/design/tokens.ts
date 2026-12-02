export type LoaderSize = 'sm' | 'md' | 'lg';
export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export interface LoaderTokenSpec {
  size: number;
  dotSize: number;
  gap: number;
  speed: number;
  cssSizeVar: string;
}

export const LOADER_TOKENS: Record<LoaderSize, LoaderTokenSpec> = {
  sm: {
    size: 20,
    dotSize: 3,
    gap: 1,
    speed: 1.15,
    cssSizeVar: 'var(--cd-loader-size-sm)',
  },
  md: {
    size: 32,
    dotSize: 4,
    gap: 2,
    speed: 1.15,
    cssSizeVar: 'var(--cd-loader-size-md)',
  },
  lg: {
    size: 44,
    dotSize: 6,
    gap: 2,
    speed: 1.15,
    cssSizeVar: 'var(--cd-loader-size-lg)',
  },
};

export const STATUS_TONES: Record<StatusTone, { bg: string; fg: string }> = {
  success: { bg: 'var(--cd-emerald-bg)', fg: 'var(--cd-emerald-fg)' },
  warning: { bg: 'var(--cd-amber-bg)', fg: 'var(--cd-amber-fg)' },
  danger: { bg: 'var(--cd-rose-bg)', fg: 'var(--cd-rose-fg)' },
  info: { bg: 'var(--cd-indigo-bg)', fg: 'var(--cd-indigo-fg)' },
  neutral: { bg: 'var(--cd-subtle)', fg: 'var(--cd-muted)' },
};

const CODE_TO_TONE: Record<string, StatusTone> = {
  HEALTHY: 'success',
  Working: 'success',
  ACTIVE: 'success',
  applied: 'success',
  SCALE_BUDGET: 'warning',
  SEO_GEO_CONTENT_GAP_BUILD_LP: 'warning',
  Watch: 'warning',
  pending_review: 'warning',
  FIX_QS_RSA_LP_FIRST: 'danger',
  Wasting: 'danger',
  failed: 'danger',
  ORGANIC_TOP2_REVIEW_PAID_SPEND: 'info',
  approved: 'info',
  MONITOR: 'neutral',
};

export function resolveStatusTone(code: string, explicitTone?: StatusTone): StatusTone {
  if (explicitTone) return explicitTone;
  return CODE_TO_TONE[code] ?? 'neutral';
}
