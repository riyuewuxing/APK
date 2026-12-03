/**
 * Frontend lightweight circuit breaker for mobile direct public market hosts.
 * Isolates upstream outages: 3 consecutive failures open the circuit for 60s,
 * after which one half-open probe is allowed; 1 success resets the breaker.
 */

export type MobileCircuitHost =
  | 'sina'
  | 'sina_pulse'
  | 'sina_us_quotes'
  | 'sina_fx'
  | 'sina_board'
  | 'tencent'
  | 'tencent_us_quotes'
  | 'tencent_hk_quotes'
  | 'tencent_chart'
  | 'tencent_smartbox'
  | 'eastmoney'
  | 'eastmoney_us_clist'
  | 'eastmoney_hk_clist'
  | 'eastmoney_ulist'
  | 'eastmoney_breadth'
  | 'eastmoney_datacenter'
  | 'eastmoney_search'
  | 'eastmoney_news'
  | 'eastmoney_kline'
  | 'cninfo_disclosure'
  | 'naver_kr'
  | 'nasdaq_screener'
  | 'tradingview'
  | 'tradingview_us_scan'
  | 'tradingview_hk_scan'
  | 'tradingview_jp_scan'
  | 'tradingview_kr_scan'
  | 'tradingview_eu_scan'
  | 'tradingview_quote_scan'
  | 'tradingview_search_scan'
  | 'yahoo'
  | 'yahoo_tnx'
  | 'yahoo_chart'
  | 'fred'
  | 'frankfurter';

export interface MobileCircuitEntry {
  consecutiveFailures: number;
  openedAt: number | null;
  halfOpenProbing: boolean;
  lastError: string | null;
}

const FAILURE_THRESHOLD = 3;
const OPEN_DURATION_MS = 60_000;

const entries = new Map<string, MobileCircuitEntry>();

function getOrCreate(host: string): MobileCircuitEntry {
  let entry = entries.get(host);
  if (!entry) {
    entry = {
      consecutiveFailures: 0,
      openedAt: null,
      halfOpenProbing: false,
      lastError: null,
    };
    entries.set(host, entry);
  }
  return entry;
}

export function isMobileCircuitOpen(host: string, now = Date.now()): boolean {
  const entry = entries.get(host);
  if (!entry || entry.openedAt === null) return false;
  if (now - entry.openedAt >= OPEN_DURATION_MS) {
    // Transition to half-open on first check after cooldown.
    // A cancelled half-open request must not keep this host blocked forever.
    if (!entry.halfOpenProbing || now - entry.openedAt >= 2 * OPEN_DURATION_MS) {
      entry.halfOpenProbing = true;
      // Bound the abandoned probe lease from the instant the probe starts.
      entry.openedAt = now - OPEN_DURATION_MS;
      return false;
    }
    return true;
  }
  return true;
}

export function recordMobileCircuitSuccess(host: string): void {
  entries.set(host, {
    consecutiveFailures: 0,
    openedAt: null,
    halfOpenProbing: false,
    lastError: null,
  });
}

export function recordMobileCircuitFailure(
  host: string,
  error?: unknown,
  now = Date.now()
): void {
  const entry = getOrCreate(host);
  const message = error instanceof Error ? error.message : error ? String(error) : 'request failed';
  entry.lastError = message;

  if (entry.halfOpenProbing) {
    entry.consecutiveFailures = FAILURE_THRESHOLD;
    entry.openedAt = now;
    entry.halfOpenProbing = false;
    return;
  }

  entry.consecutiveFailures += 1;
  if (entry.consecutiveFailures >= FAILURE_THRESHOLD) {
    entry.openedAt = now;
  }
}

export function getMobileCircuitBreakerState(host: string): Readonly<MobileCircuitEntry> | null {
  const entry = entries.get(host);
  return entry ? { ...entry } : null;
}

export function resetMobileCircuitBreakers(host?: string): void {
  if (host) {
    entries.delete(host);
    return;
  }
  entries.clear();
}
