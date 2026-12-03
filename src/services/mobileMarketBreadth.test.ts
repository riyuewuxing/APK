import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMobileBreadthCache,
  fetchMobileMarketBreadth,
  getMobileBreadthSnapshotStats,
} from './mobileMarketBreadth';
import { resetMobileCircuitBreakers } from './mobileCircuitBreaker';

describe('mobileMarketBreadth', () => {
  beforeEach(() => {
    resetMobileCircuitBreakers();
    clearMobileBreadthCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('aggregates Eastmoney light breadth, Top 20 rankings, and ZT/DT pool counts', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => storage.set(k, v),
      removeItem: (k: string) => storage.delete(k),
    });

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('ulist.np/get')) {
        return new Response(
          JSON.stringify({
            data: {
              diff: [
                { f12: '000001', f13: 1, f6: 520_000_000_000, f104: 1350, f105: 800, f106: 70 },
                { f12: '399001', f13: 0, f6: 680_000_000_000, f104: 1750, f105: 950, f106: 90 },
                { f12: '899050', f13: 0, f6: 20_000_000_000, f104: 160, f105: 85, f106: 15 },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('clist/get')) {
        const isAsc = url.includes('po=0');
        return new Response(
          JSON.stringify({
            data: {
              total: 5260,
              diff: [
                {
                  f12: isAsc ? '000002' : '600519',
                  f13: isAsc ? 0 : 1,
                  f14: isAsc ? '万科A' : '贵州茅台',
                  f2: isAsc ? 8.1 : 1520.0,
                  f3: isAsc ? -9.8 : 6.5,
                  f4: isAsc ? -0.88 : 92.8,
                  f6: 3_500_000_000,
                  f8: 2.34,
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('getTopicZTPool')) {
        return new Response(JSON.stringify({ data: { tc: 68 } }), { status: 200 });
      }
      if (url.includes('getTopicDTPool')) {
        return new Response(JSON.stringify({ data: { tc: 7 } }), { status: 200 });
      }
      throw new Error('unexpected url: ' + url);
    });

    const payload = await fetchMobileMarketBreadth({
      force: true,
      fetcher,
      nowUtc: new Date('2026-12-03T07:00:00Z'),
    });

    expect(payload.summary.riseCount).toBe(3260);
    expect(payload.summary.fallCount).toBe(1835);
    expect(payload.summary.flatCount).toBe(175);
    expect(payload.summary.limitUpCount).toBe(68);
    expect(payload.summary.limitDownCount).toBe(7);
    expect(payload.summary.totalAmount).toBeCloseTo(122_000_000, 1); // 1.22万亿 = 122000000万元
    expect(payload.rankings.rise[0]?.code).toBe('sh600519');
    expect(payload.rankings.rise[0]?.amount).toBe(350_000); // 万元
    expect(payload.rankings.fall[0]?.code).toBe('sz000002');
    expect(getMobileBreadthSnapshotStats().count).toBe(1);

    // Offline recovery
    vi.stubGlobal('navigator', { onLine: false });
    const offline = await fetchMobileMarketBreadth();
    expect(offline.stale).toBe(true);
    expect(offline.summary.riseCount).toBe(3260);
  });

  it('falls back to Sina rank endpoints when Eastmoney fails', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('eastmoney.com')) {
        return new Response('unavailable', { status: 503 });
      }
      if (url.includes('getHQNodeData')) {
        return new Response(
          JSON.stringify([
            { symbol: 'sh600000', code: '600000', name: '浦发银行', trade: '10.20', pricechange: '0.50', changepercent: '5.15', amount: '1200000000', turnoverratio: '1.85' },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('getHQNodeStockCount')) {
        return new Response(JSON.stringify('5300'), { status: 200 });
      }
      if (url.includes('hq.sinajs.cn')) {
        return new Response('var hq_str_s_sh000001="上证指数,3300,10,0.3,10000,50000000";', { status: 200 });
      }
      throw new Error('unexpected url: ' + url);
    });

    const payload = await fetchMobileMarketBreadth({ force: true, fetcher });
    expect(payload.source).toBe('sina_light');
    expect(payload.rankings.rise[0]?.code).toBe('sh600000');
    expect(payload.summary.totalAmount).toBe(50_000_000);
    expect(payload.summary.totalCount).toBe(5300);
  });

  it('preserves Eastmoney ulist.np breadth and push2ex ZT/DT when clist/get drops and falls back to Sina rankings', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('ulist.np/get')) {
        return new Response(
          JSON.stringify({
            data: {
              diff: [
                { f12: '000001', f13: 1, f6: 700_000_000_000, f104: 1500, f105: 700, f106: 80 },
                { f12: '399001', f13: 0, f6: 900_000_000_000, f104: 1800, f105: 1000, f106: 90 },
                { f12: '899050', f13: 0, f6: 16_000_000_000, f104: 160, f105: 170, f106: 15 },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('clist/get')) {
        throw new Error('unexpected end of stream');
      }
      if (url.includes('getTopicZTPool')) {
        return new Response(JSON.stringify({ data: { tc: 88 } }), { status: 200 });
      }
      if (url.includes('getTopicDTPool')) {
        return new Response(JSON.stringify({ data: { tc: 5 } }), { status: 200 });
      }
      if (url.includes('getHQNodeData')) {
        return new Response(
          JSON.stringify([
            { symbol: 'sh688845', code: '688845', name: 'C傲拓', trade: '68.12', pricechange: '-5.35', changepercent: '-7.28', amount: '1216630581', turnoverratio: '62.67' },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('getHQNodeStockCount')) {
        return new Response(JSON.stringify('5582'), { status: 200 });
      }
      throw new Error('unexpected url: ' + url);
    });

    const payload = await fetchMobileMarketBreadth({
      force: true,
      fetcher,
      nowUtc: new Date('2026-12-03T07:00:00Z'),
    });

    expect(payload.source).toBe('eastmoney_summary_sina_ranks');
    expect(payload.summary.riseCount).toBe(3460);
    expect(payload.summary.fallCount).toBe(1870);
    expect(payload.summary.flatCount).toBe(185);
    expect(payload.summary.limitUpCount).toBe(88);
    expect(payload.summary.limitDownCount).toBe(5);
    expect(payload.summary.totalAmount).toBeCloseTo(161_600_000, 1);
    expect(payload.rankings.rise[0]?.code).toBe('sh688845');
  });

  it('converts Sina s_bj899050 turnover from yuan to 万元 when summing totalAmount', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('eastmoney.com')) {
        return new Response('unavailable', { status: 503 });
      }
      if (url.includes('getHQNodeData')) {
        return new Response(
          JSON.stringify([
            { symbol: 'sh600000', code: '600000', name: '浦发银行', trade: '10.20', pricechange: '0.50', changepercent: '5.15', amount: '1200000000', turnoverratio: '1.85' },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('getHQNodeStockCount')) {
        return new Response(JSON.stringify('5582'), { status: 200 });
      }
      if (url.includes('hq.sinajs.cn')) {
        return new Response(
          [
            'var hq_str_s_sh000001="上证指数,3664.02,-3.73,-0.10,4429836,72871992";',
            'var hq_str_s_sz399001="深证成指,11035.20,-27.23,-0.25,604039835,89955038";',
            'var hq_str_s_bj899050="北证50,879.50,-0.49,-0.055,815925191,16174322666.000";',
          ].join('\n'),
          { status: 200 }
        );
      }
      throw new Error('unexpected url: ' + url);
    });

    const payload = await fetchMobileMarketBreadth({ force: true, fetcher });
    expect(payload.summary.totalAmount).toBeCloseTo(72871992 + 89955038 + 1617432.2666, 2);
  });

  it('fills rise/fall/flat and ZT/DT counts from CLS up_down_dis + push2ex when Eastmoney push2 ulist drops', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('push2.eastmoney.com')) {
        throw new Error('unexpected end of stream');
      }
      if (url.includes('getTopicZTPool')) {
        return new Response(JSON.stringify({ data: { tc: 88 } }), { status: 200 });
      }
      if (url.includes('getTopicDTPool')) {
        return new Response(JSON.stringify({ data: { tc: 15 } }), { status: 200 });
      }
      if (url.includes('x-quote.cls.cn')) {
        return new Response(
          JSON.stringify({
            code: 200,
            data: {
              up_down_dis: {
                up_num: 91,
                down_num: 15,
                rise_num: 3368,
                fall_num: 1690,
                flat_num: 167,
              },
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('getHQNodeData')) {
        return new Response(
          JSON.stringify([
            { symbol: 'bj920304', code: '920304', name: '迪尔化工', trade: '10.08', pricechange: '2.32', changepercent: '29.90', amount: '500000000', turnoverratio: '12.5' },
          ]),
          { status: 200 }
        );
      }
      if (url.includes('getHQNodeStockCount')) {
        return new Response(JSON.stringify('5582'), { status: 200 });
      }
      if (url.includes('hq.sinajs.cn')) {
        return new Response('var hq_str_s_sh000001="上证指数,3664.02,-3.73,-0.10,4429836,72871992";', { status: 200 });
      }
      throw new Error('unexpected url: ' + url);
    });

    const payload = await fetchMobileMarketBreadth({
      force: true,
      fetcher,
      nowUtc: new Date('2026-12-03T11:15:00Z'),
    });

    expect(payload.source).toBe('cls_sina_light');
    expect(payload.summary.riseCount).toBe(3368);
    expect(payload.summary.fallCount).toBe(1690);
    expect(payload.summary.flatCount).toBe(167);
    expect(payload.summary.limitUpCount).toBe(88);
    expect(payload.summary.limitDownCount).toBe(15);
    expect(payload.summary.riseFallCovered).toBe(5225);
    expect(payload.rankings.rise[0]?.code).toBe('bj920304');
  });
});
