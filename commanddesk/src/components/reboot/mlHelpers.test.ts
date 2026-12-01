import { describe, expect, it } from 'vitest';
import type { MlWeights } from '../../types/domain';
import { clampWeight, computeTrainingReadinessPct, weightsEqual } from './mlHelpers';

describe('mlHelpers', () => {
  it('computes cold-start training readiness percentage', () => {
    expect(
      computeTrainingReadinessPct({
        search_term_rows: 406,
        total_leads: 5,
        closed_jobs: 1,
        min_leads_for_gbdt: 20,
        min_closed_for_gbdt: 3,
        gbdt_ready: false,
      }),
    ).toBe(29);

    expect(
      computeTrainingReadinessPct({
        search_term_rows: 800,
        total_leads: 25,
        closed_jobs: 5,
        min_leads_for_gbdt: 20,
        min_closed_for_gbdt: 3,
        gbdt_ready: true,
      }),
    ).toBe(100);
  });

  it('clamps weights and detects equality', () => {
    expect(clampWeight(1.2, 0.3, 0.98)).toBe(0.98);
    expect(clampWeight(Number.NaN, 0.3, 0.98)).toBe(0.3);

    const a: MlWeights = {
      target_net_margin: 0.3,
      weekly_budget_cap: 700,
      min_waste_spend: 50,
      gamma: 0.78,
      risk_aversion: 0.25,
      min_cluster_size: 4,
      lookback_days: 30,
      model_backend: 'lightgbm',
      colab_gpu: 'T4',
    };
    expect(weightsEqual(a, { ...a })).toBe(true);
    expect(weightsEqual(a, { ...a, gamma: 0.85 })).toBe(false);
  });
});
