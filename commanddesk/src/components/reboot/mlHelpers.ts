import type { MlTrainingProgress, MlWeights } from '../../types/domain';

export function computeTrainingReadinessPct(progress: MlTrainingProgress): number {
  const leadRatio = Math.min(1, progress.total_leads / Math.max(1, progress.min_leads_for_gbdt));
  const closedRatio = Math.min(1, progress.closed_jobs / Math.max(1, progress.min_closed_for_gbdt));
  return Math.round(((leadRatio + closedRatio) / 2) * 100);
}

export function clampWeight(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function weightsEqual(a: MlWeights, b: MlWeights): boolean {
  return (
    Math.abs(a.target_net_margin - b.target_net_margin) < 1e-4 &&
    Math.abs(a.weekly_budget_cap - b.weekly_budget_cap) < 1e-2 &&
    Math.abs(a.min_waste_spend - b.min_waste_spend) < 1e-2 &&
    Math.abs(a.gamma - b.gamma) < 1e-4 &&
    Math.abs(a.risk_aversion - b.risk_aversion) < 1e-4 &&
    a.min_cluster_size === b.min_cluster_size &&
    a.lookback_days === b.lookback_days &&
    a.model_backend === b.model_backend &&
    a.colab_gpu === b.colab_gpu
  );
}
