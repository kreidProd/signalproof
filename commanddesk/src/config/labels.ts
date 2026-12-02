import rawLabels from './labels.json';

export type LabelsCatalog = typeof rawLabels;
export type LoadingLabelKey = keyof LabelsCatalog['loading'];
export type EmptyLabelKey = keyof LabelsCatalog['empty'];
export type StatusLabelKey = keyof LabelsCatalog['status'];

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
