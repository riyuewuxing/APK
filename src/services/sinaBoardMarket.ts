import type { IndustryBoard, IndustryBoardConstituent } from 'stock-sdk';
import { hasUnsafeTextChar } from '@/utils/textSanitize';

type Kind = 'industry' | 'concept';
const LIST = 'https://money.finance.sina.com.cn/q/view/newFLJK.php';
const DETAIL = 'https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/';
const MAX_BYTES = 1024 * 1024;
const PAGE = 80;

function number(v: unknown): number | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  if (typeof v === 'string' && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function divide(v: unknown, unit: number): number | null {
  const n = number(v);
  return n === null ? null : n / unit;
}
function label(v: unknown): string | null {
  return typeof v === 'string' && v.trim() && v.length <= 100 && !hasUnsafeTextChar(v) ? v.trim() : null;
}
export function isSinaBoardCode(code: string): boolean {
  return /^(?:hangye_|gn_)[A-Za-z0-9_]{1,80}$/.test(code);
}
function parseList(body: string, kind: Kind) {
  const match = /^var\s+S_Finance_bankuai_(industry|class)\s*=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(body.trim());
  if (!match || match[1] !== (kind === 'industry' ? 'industry' : 'class')) throw new Error('新浪板块格式不符');
  const raw: unknown = JSON.parse(match[2]);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('新浪板块数据无效');
  const rows: (IndustryBoard & { amount: number; constituentCount: number | null; source: string; leadingStockCode: string | null; priceScale: string })[] = [];
  for (const [code, v] of Object.entries(raw)) {
    if (typeof v !== 'string' || !isSinaBoardCode(code) || !code.startsWith(kind === 'industry' ? 'hangye_' : 'gn_')) continue;
    const a = v.split(',');
    const name = label(a[1]), changePercent = number(a[5]), amount = divide(a[7], 10000);
    if (a.length !== 13 || a[0] !== code || !name || changePercent === null || amount === null || amount < 0) continue;
    rows.push({
      rank: 0, code, name, price: number(a[3]), change: number(a[4]), changePercent,
      totalMarketCap: null, turnoverRate: null, riseCount: null, fallCount: null,
      leadingStock: label(a[12]), leadingStockChangePercent: number(a[9]),
      leadingStockCode: /^(?:sh|sz|bj)\d{6}$/.test(a[8]) ? a[8] : null,
      constituentCount: number(a[2]), amount, source: 'sina_sector_spot', priceScale: 'avg_price',
    });
  }
  if (!rows.length) throw new Error('新浪板块没有有效行情');
  return rows.sort((a, b) => b.amount - a.amount).map((r, i) => ({ ...r, rank: i + 1 }));
}

async function requestText(url: string, fetcher: typeof fetch): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await fetcher(url, { signal: controller.signal, credentials: 'omit', redirect: 'error', cache: 'no-store', headers: { Accept: 'application/json, text/plain, */*' } });
    if (!response.ok) throw new Error('新浪 HTTP ' + response.status);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('新浪响应大小异常');
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { return new TextDecoder('gb18030', { fatal: true }).decode(bytes); }
  } finally { clearTimeout(timer); }
}

export async function fetchSinaBoardList(kind: Kind, fetcher: typeof fetch = fetch) {
  return parseList(await requestText(LIST + '?param=' + (kind === 'industry' ? 'industry' : 'class'), fetcher), kind);
}

export async function fetchSinaBoardConstituents(code: string, fetcher: typeof fetch = fetch) {
  if (!isSinaBoardCode(code)) throw new Error('不支持的新浪板块代码');
  const count = number(JSON.parse(await requestText(DETAIL + 'Market_Center.getHQNodeStockCount?node=' + encodeURIComponent(code), fetcher)));
  if (count === null || !Number.isInteger(count) || count <= 0 || count > 2000) throw new Error('新浪成分数量异常');
  const rows: (IndustryBoardConstituent & { totalMarketCap: number | null; source: string })[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= Math.ceil(count / PAGE); page++) {
    const params = new URLSearchParams({ page: String(page), num: String(PAGE), sort: 'symbol', asc: '1', node: code, symbol: '', _s_r_a: 'page' });
    const data: unknown = JSON.parse(await requestText(DETAIL + 'Market_Center.getHQNodeData?' + params, fetcher));
    if (!Array.isArray(data) || !data.length) throw new Error('新浪成分分页缺失');
    for (const x of data) {
      if (!x || typeof x !== 'object') throw new Error('新浪成分行无效');
      const symbol = x.code, name = label(x.name);
      if (typeof symbol !== 'string' || !/^\d{6}$/.test(symbol) || !name || seen.has(symbol)) throw new Error('新浪成分身份异常');
      seen.add(symbol);
      const prevClose = number(x.settlement), high = number(x.high), low = number(x.low);
      rows.push({
        rank: rows.length + 1, code: symbol, name, price: number(x.trade), changePercent: number(x.changepercent),
        change: number(x.pricechange), volume: divide(x.volume, 100), amount: divide(x.amount, 10000),
        amplitude: prevClose !== null && prevClose > 0 && high !== null && low !== null ? (high - low) / prevClose * 100 : null,
        high, low, open: number(x.open), prevClose, turnoverRate: number(x.turnoverratio), pe: number(x.per),
        pb: number(x.pb), totalMarketCap: divide(x.mktcap, 10000), source: 'sina_sector_spot',
      });
    }
  }
  if (rows.length !== count) throw new Error('新浪成分覆盖不完整');
  return rows;
}
