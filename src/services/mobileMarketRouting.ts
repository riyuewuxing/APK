/**
 * Public market read routing. Only board lists are persisted; research and
 * workstation credentials never enter this independent cache.
 */
export function isIndependentBoardRead(path: string): boolean {
  return /^\/api\/market\/boards\/(?:industry|concept)(?:\/[A-Za-z0-9_%.-]+\/constituents)?$/.test(path);
}
export interface MarketReceipt {
  source: 'mobile' | 'workstation' | 'snapshot';
  retrievedAt: number;
  provider?: 'hithink_finance';
  expectedCount?: number;
  displayedCount?: number;
  sourceReadyAt?: number;
}
const receipts = new Map<string, MarketReceipt>();
const listPath = (path: string) => /^\/api\/market\/boards\/(?:industry|concept)$/.test(path);
const cacheKey = (path: string) => 'public-market-v1:' + path;
export function getMobileMarketReadReceipt(path: string): MarketReceipt | undefined {
  return receipts.get(path);
}
function validSnapshotRows(rows: unknown): boolean {
  return Array.isArray(rows) && rows.length > 0 && rows.length <= 2000 && rows.every(r =>
    r && typeof r === 'object' && typeof r.code === 'string' &&
    /^(?:hangye_|gn_)[A-Za-z0-9_]{1,80}$/.test(r.code) &&
    typeof r.name === 'string' && !/[<>{}\x00-\x1f\x7f]/.test(r.name) &&
    (r.leadingStock === null || (typeof r.leadingStock === 'string' && !/[<>{}\x00-\x1f\x7f]/.test(r.leadingStock))) &&
    Number.isFinite(r.changePercent) && Number.isFinite(r.amount) && r.amount >= 0);
}
function readBoardSnapshot<T>(path:string):T|undefined {
  if (listPath(path)) {
    try {
      const raw = localStorage.getItem(cacheKey(path));
      if (raw && raw.length <= 512 * 1024) {
        const value = JSON.parse(raw);
        if (Number.isFinite(value.retrievedAt) && value.retrievedAt > 0 &&
            value.retrievedAt <= Date.now() && validSnapshotRows(value.rows)) {
          receipts.set(path,{source:'snapshot',retrievedAt:value.retrievedAt});
          return value.rows as T;
        }
      }
    } catch { /* never return invalid cached data */ }
  }
  return undefined;
}
export async function loadMobileMarketRows<T>(
  direct: () => Promise<T>,
  workstation: () => Promise<T>,
  path = '',
): Promise<T> {
  if (listPath(path) && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const cached = readBoardSnapshot<T>(path);
    if(cached !== undefined)return cached;
    throw new Error('设备未联网，尚无可用板块快照');
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('设备未联网');
    const result = await direct();
    if (Array.isArray(result) && result.length > 0) {
      const retrievedAt = Date.now();
      if (path) receipts.set(path, {source:'mobile', retrievedAt});
      if (listPath(path) && validSnapshotRows(result)) {
        try {
          const value = JSON.stringify({retrievedAt, rows:result});
          if (value.length <= 512 * 1024) localStorage.setItem(cacheKey(path), value);
        } catch { /* storage unavailable: live result is still valid */ }
      }
      return result;
    }
  } catch { /* try workstation */ }
  let failure: unknown;
  try {
    const result = await workstation();
    if (Array.isArray(result) && result.length > 0) {
      if (path) receipts.set(path, {source:'workstation', retrievedAt:Date.now()});
      return result;
    }
  } catch (e) { failure = e; }
  const cached = readBoardSnapshot<T>(path);
  if(cached !== undefined)return cached;
  if (failure) throw failure;
  throw new Error('行情暂不可用：手机数据源及电脑行情均未返回有效数据');
}

export function clearIndependentBoardSnapshots(): void {
  receipts.clear();
  for (const kind of ['industry','concept']) {
    try { localStorage.removeItem(cacheKey('/api/market/boards/'+kind)); } catch { /* storage unavailable */ }
  }
}
