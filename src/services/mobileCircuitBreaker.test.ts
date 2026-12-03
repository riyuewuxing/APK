import { beforeEach, describe, expect, it } from 'vitest';
import {
  getMobileCircuitBreakerState,
  isMobileCircuitOpen,
  recordMobileCircuitFailure,
  recordMobileCircuitSuccess,
  resetMobileCircuitBreakers,
} from './mobileCircuitBreaker';

describe('mobileCircuitBreaker', () => {
  beforeEach(() => {
    resetMobileCircuitBreakers();
  });

  it('opens after 3 consecutive failures and resets after cooldown + 1 success', () => {
    const t0 = 1_700_000_000_000;
    expect(isMobileCircuitOpen('sina', t0)).toBe(false);

    recordMobileCircuitFailure('sina', 'err1', t0);
    recordMobileCircuitFailure('sina', 'err2', t0 + 1000);
    expect(isMobileCircuitOpen('sina', t0 + 1500)).toBe(false);

    recordMobileCircuitFailure('sina', 'err3', t0 + 2000);
    expect(isMobileCircuitOpen('sina', t0 + 5000)).toBe(true);
    expect(getMobileCircuitBreakerState('sina')?.consecutiveFailures).toBe(3);

    // After 60s cooldown, first check enters half-open and allows 1 probe;
    // subsequent concurrent checks see circuit still open until probe finishes.
    expect(isMobileCircuitOpen('sina', t0 + 62_001)).toBe(false);
    expect(isMobileCircuitOpen('sina', t0 + 62_002)).toBe(true);

    // Probe failure re-opens immediately
    recordMobileCircuitFailure('sina', 'err-probe', t0 + 62_100);
    expect(isMobileCircuitOpen('sina', t0 + 62_200)).toBe(true);

    // After another 60s, probe succeeds and resets breaker
    expect(isMobileCircuitOpen('sina', t0 + 122_200)).toBe(false);
    recordMobileCircuitSuccess('sina');
    expect(isMobileCircuitOpen('sina', t0 + 122_300)).toBe(false);
    expect(getMobileCircuitBreakerState('sina')?.consecutiveFailures).toBe(0);
  });

  it('recovers an abandoned half-open probe after a bounded lease', () => {
    const t0 = 1_700_000_000_000;
    for (let i=0;i<3;i++) recordMobileCircuitFailure('tradingview', 'err', t0);
    expect(isMobileCircuitOpen('tradingview', t0 + 60_001)).toBe(false);
    expect(isMobileCircuitOpen('tradingview', t0 + 60_002)).toBe(true);
    expect(isMobileCircuitOpen('tradingview', t0 + 120_002)).toBe(false);
  });

  it('isolates hosts independently', () => {
    recordMobileCircuitFailure('sina', 'err');
    recordMobileCircuitFailure('sina', 'err');
    recordMobileCircuitFailure('sina', 'err');
    expect(isMobileCircuitOpen('sina')).toBe(true);
    expect(isMobileCircuitOpen('tencent')).toBe(false);
  });
});
