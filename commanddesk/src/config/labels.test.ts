import { describe, expect, it } from 'vitest';
import { classifyError, labels } from './labels';

describe('classifyError', () => {
  it('detects billing depletion from HTTP 402 or message', () => {
    const res = classifyError(new Error('HTTP 402 RESOURCE_EXHAUSTED'));
    expect(res.code).toBe('ERR_BILLING_DEPLETED');
    expect(res.message).toBe(labels.errorCodes.ERR_BILLING_DEPLETED);
  });

  it('detects rate limits, auth failures, and timeouts', () => {
    expect(classifyError('HTTP 429 rate limit').code).toBe('ERR_RATE_LIMITED');
    expect(classifyError('401 Unauthorized').code).toBe('ERR_AUTH_UNAUTHORIZED');
    expect(classifyError('Request timed out').code).toBe('ERR_NETWORK_TIMEOUT');
  });

  it('resolves explicit ERR_* codes and falls back to ERR_UNKNOWN', () => {
    expect(classifyError('ERR_VPS_INVALID_UNIT').code).toBe('ERR_VPS_INVALID_UNIT');
    expect(classifyError('something weird').code).toBe('ERR_UNKNOWN');
  });
});
