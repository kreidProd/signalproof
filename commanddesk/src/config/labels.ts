import rawLabels from './labels.json';

export type LabelsCatalog = typeof rawLabels;
export type LoadingLabelKey = keyof LabelsCatalog['loading'];
export type EmptyLabelKey = keyof LabelsCatalog['empty'];
export type StatusLabelKey = keyof LabelsCatalog['status'];
export type ErrorCodeKey = keyof LabelsCatalog['errorCodes'];

export const labels: LabelsCatalog = rawLabels;
export const t: LabelsCatalog = labels;

export function getLoadingLabel(key?: LoadingLabelKey, fallback?: string): string {
  if (fallback) return fallback;
  if (key && key in labels.loading) {
    return labels.loading[key];
  }
  return labels.loading.default;
}

export function getStatusLabel(code: string): string {
  const map = labels.status as Record<string, string>;
  return map[code] ?? code;
}

export function classifyError(input: unknown): { code: ErrorCodeKey; message: string } {
  const raw = input instanceof Error ? input.message : String(input ?? '');
  const codes = Object.keys(labels.errorCodes) as ErrorCodeKey[];
  const explicit = codes.find((k) => raw.includes(k));
  if (explicit) {
    return { code: explicit, message: labels.errorCodes[explicit] };
  }
  const lower = raw.toLowerCase();
  let code: ErrorCodeKey = 'ERR_UNKNOWN';
  if (lower.includes('402') || lower.includes('billing') || lower.includes('credits') || lower.includes('depleted')) {
    code = 'ERR_BILLING_DEPLETED';
  } else if (lower.includes('429') || lower.includes('rate limit')) {
    code = 'ERR_RATE_LIMITED';
  } else if (lower.includes('401') || lower.includes('403') || lower.includes('unauthorized')) {
    code = 'ERR_AUTH_UNAUTHORIZED';
  } else if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('unreachable') || lower.includes('network')) {
    code = 'ERR_NETWORK_TIMEOUT';
  } else if (lower.includes('invalid reboot service')) {
    code = 'ERR_VPS_INVALID_UNIT';
  } else if (lower.includes('systemctl') || lower.includes('trigger')) {
    code = 'ERR_VPS_TRIGGER_FAILED';
  } else if (lower.includes('missing') || lower.includes('not configured')) {
    code = 'ERR_CONFIG_MISSING';
  }
  return { code, message: labels.errorCodes[code] };
}
