import { describe, expect, it } from 'vitest';
import { getLoadingLabel, getStatusLabel, labels } from '../../config/labels';
import { LOADER_TOKENS, resolveStatusTone, STATUS_TONES } from '../../design/tokens';

describe('CommandDesk design tokens and labels', () => {
  it('exposes tokenized loader sizes for sm, md, lg', () => {
    expect(LOADER_TOKENS.sm.size).toBe(20);
    expect(LOADER_TOKENS.md.size).toBe(32);
    expect(LOADER_TOKENS.lg.size).toBe(44);
    expect(LOADER_TOKENS.md.cssSizeVar).toBe('var(--cd-loader-size-md)');
  });

  it('resolves loading and status labels from single labels.json', () => {
    expect(getLoadingLabel('workspace')).toBe(labels.loading.workspace);
    expect(getLoadingLabel('mlOptimizer')).toBe(labels.loading.mlOptimizer);
    expect(getLoadingLabel(undefined, 'Custom')).toBe('Custom');
    expect(getStatusLabel('SCALE_BUDGET')).toBe(labels.status.SCALE_BUDGET);
  });

  it('maps diagnostic codes to semantic CSS-var status tones', () => {
    expect(resolveStatusTone('HEALTHY')).toBe('success');
    expect(resolveStatusTone('SCALE_BUDGET')).toBe('warning');
    expect(resolveStatusTone('FIX_QS_RSA_LP_FIRST')).toBe('danger');
    expect(resolveStatusTone('UNKNOWN_CODE')).toBe('neutral');
    expect(STATUS_TONES.success.bg).toBe('var(--cd-emerald-bg)');
  });
});
