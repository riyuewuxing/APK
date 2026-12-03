import { afterEach, describe, expect, it, vi } from 'vitest';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { mobileCompatFetch, nativeFetchJson, nativeFetchText } from './mobileNativeHttp';

const mockHttpRequest = vi.hoisted(() => vi.fn());

vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  return {
    ...actual,
    CapacitorHttp: {
      ...actual.CapacitorHttp,
      request: mockHttpRequest,
    },
  };
});

describe('mobileNativeHttp', () => {
  afterEach(() => {
    mockHttpRequest.mockReset();
    vi.restoreAllMocks();
  });

  it('decodes GB18030 text cleanly through injected web fetcher', async () => {
    // GBK/GB18030 bytes for "上证指数" = C9 CF D6 A4 D6 B8 CA FD
    const gbkBytes = new Uint8Array([0xc9, 0xcf, 0xd6, 0xa4, 0xd6, 0xb8, 0xca, 0xfd]);
    const fetcher = vi.fn(async () => new Response(gbkBytes, { status: 200 }));

    const result = await nativeFetchText('https://hq.sinajs.cn/list=sh000001', {
      headers: { Referer: 'https://finance.sina.com.cn/' },
      encoding: 'gb18030',
      fetcher,
    });

    expect(result.status).toBe(200);
    expect(result.text).toBe('上证指数');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('parses JSON response and throws loudly on non-2xx HTTP status', async () => {
    const okFetcher = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    const res = await nativeFetchJson<{ ok: number }>('https://example.com/data', { fetcher: okFetcher });
    expect(res.data).toEqual({ ok: 1 });

    const errFetcher = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    await expect(nativeFetchJson('https://example.com/deny', { fetcher: errFetcher })).rejects.toThrow('HTTP 403');
  });

  it('uses CapacitorHttp.request with arraybuffer base64 decoding when native platform is active', async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    // Base64 of GB18030 bytes for "上证" = C9 CF D6 A4 -> yc/WpA==
    mockHttpRequest.mockResolvedValue({
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
      url: 'https://hq.sinajs.cn/list=sh000001',
      data: 'yc/WpA==',
    });

    const textRes = await nativeFetchText('https://hq.sinajs.cn/list=sh000001', {
      headers: { Referer: 'https://finance.sina.com.cn/' },
      encoding: 'gb18030',
    });
    expect(textRes.text).toBe('上证');
    expect(CapacitorHttp.request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://hq.sinajs.cn/list=sh000001',
        headers: { Referer: 'https://finance.sina.com.cn/' },
        responseType: 'arraybuffer',
      })
    );
  });

  it('mobileCompatFetch preserves globalThis.fetch on desktop and injects Referer on native', async () => {
    const webFetch = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', webFetch);
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false);

    const desktopResp = await mobileCompatFetch('https://example.com/test');
    expect(await desktopResp.text()).toBe('ok');
    expect(webFetch).toHaveBeenCalledOnce();

    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    mockHttpRequest.mockResolvedValue({
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      url: 'https://push2.eastmoney.com/api/test',
      data: { rc: 0 },
    });
    const nativeResp = await mobileCompatFetch('https://push2.eastmoney.com/api/test');
    expect(await nativeResp.json()).toEqual({ rc: 0 });
    expect(CapacitorHttp.request).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: expect.objectContaining({ Referer: 'https://quote.eastmoney.com/' }),
      })
    );
  });
});
