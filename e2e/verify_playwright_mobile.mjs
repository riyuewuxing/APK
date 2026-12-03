import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pwDir = process.env.PW_ROOT;
let chromium;
try {
  ({ chromium } = pwDir
    ? require(path.resolve(pwDir, 'node_modules', 'playwright'))
    : require('playwright'));
} catch {
  ({ chromium } = pwDir
    ? require(path.resolve(pwDir, 'node_modules', 'playwright-core'))
    : require('playwright-core'));
}

function parseArgs(argv) {
  const out = { baseUrl: 'http://127.0.0.1:8502', outDir: 'e2e_artifacts_ui' };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--base-url' && argv[i + 1]) out.baseUrl = argv[++i];
    if (argv[i] === '--out-dir' && argv[i + 1]) out.outDir = argv[++i];
  }
  return out;
}

function buildTencentQuoteBody(rawUrl) {
  const u = new URL(rawUrl);
  const q = u.searchParams.get('q') || 'sh600900';
  const codes = q.split(',').map((s) => s.trim()).filter(Boolean);
  return codes
    .map((code) => {
      const bare = code.replace(/^(sh|sz|bj|hk)/i, '');
      const f = new Array(55).fill('0');
      f[0] = '1';
      f[1] = `Demo_${bare}`;
      f[2] = bare;
      f[3] = '28.50';
      f[4] = '28.20';
      f[5] = '28.30';
      f[6] = '120000';
      f[30] = '20261113150000';
      f[31] = '0.30';
      f[32] = '1.06';
      f[33] = '28.60';
      f[34] = '28.10';
      f[37] = '34200';
      f[38] = '0.52';
      f[39] = '18.5';
      f[44] = '6800.0';
      f[45] = '6800.0';
      f[46] = '2.80';
      f[47] = '31.02';
      f[48] = '25.38';
      return `v_${code}="${f.join('~')}";`;
    })
    .join('\n');
}

function buildTradingDates(count = 60) {
  const dates = [];
  const cur = new Date('2026-11-13T00:00:00Z');
  while (dates.length < count) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) {
      dates.unshift(cur.toISOString().slice(0, 10));
    }
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return dates;
}

const TRADING_DATES = buildTradingDates(60);

function handleExternalQuoteRoute(route) {
  const reqUrl = route.request().url();
  const u = new URL(reqUrl);
  const host = u.hostname.toLowerCase();

  // Synthetic provider-format payloads for the independent mobile market route.
  // Do not substitute the workstation /api/market/global endpoint.
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': '*' };
  if (host === 'scanner.tradingview.com' && u.pathname === '/korea/scan') {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const data = Array.from({length: 12}, (_, i) => {
      const code = i === 0 ? '005930' : String(990000 + i);
      return {s: 'KRX:' + code, d: [code, i === 0 ? 'Samsung Electronics' : 'Synthetic KR ' + i, 10000 + i, i % 2 ? -1 : 2, 1000, 1e12 - i * 1e9, 'Electronic Technology', 'Semiconductors', '电子科技', '半导体', 'KRX', 'KRW', 1e8, 10, 'South Korea', 'stock', 9800, 200]};
    });
    return route.fulfill({status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({data})});
  }
  if (host === 'scanner.tradingview.com' && u.pathname === '/global/scan') {
    if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers: cors});
    const requested = route.request().postDataJSON()?.symbols?.tickers ?? [];
    const data = requested.includes('KRX:005930') ? [{s: 'KRX:005930', d: ['005930', 'Samsung Electronics', 10000, 2, 1000, 1e12, 'Electronic Technology', 'Semiconductors', '电子科技', '半导体', 'KRX', 'KRW', 1e8, 10, 'South Korea', 'stock', 9800, 200]}] : [];
    return route.fulfill({status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({data})});
  }
  if (host === 'query1.finance.yahoo.com' && u.pathname === '/v8/finance/chart/005930.KS') {
    const intraday = !['1d', '1wk'].includes(u.searchParams.get('interval'));
    const step = intraday ? 60 : u.searchParams.get('interval') === '1wk' ? 604800 : 86400;
    const start = Date.parse('2026-11-13T00:00:00Z') / 1000;
    const timestamp = Array.from({length: 30}, (_, i) => start - (29-i)*step);
    const close = timestamp.map((_, i) => 9800+i*5);
    const result = [{meta: {symbol: '005930.KS', currency: 'KRW', exchangeTimezoneName: 'Asia/Seoul', chartPreviousClose: 9800}, timestamp, indicators: {quote: [{open: close.map(v=>v-2), high: close.map(v=>v+10), low: close.map(v=>v-10), close, volume: close.map(()=>1000)}]}}];
    return route.fulfill({status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify({chart: {result, error: null}})});
  }
  if (host === 'money.finance.sina.com.cn' && u.pathname === '/q/view/newFLJK.php') {
    const kind = u.searchParams.get('param') === 'class' ? 'class' : 'industry';
    const prefix = kind === 'class' ? 'gn_' : 'hangye_';
    const rows = Object.fromEntries(Array.from({length: 12}, (_, i) => {
      const code = prefix + 'fixture' + i;
      return [code, [code, '合成板块' + i, 5, 20, 0.2, i % 2 ? -1 : 2, 10000, 100000000 - i * 1000000, 'sh600900', 1, 0.2, 20, '合成个股'].join(',')];
    }));
    return route.fulfill({status: 200, headers: cors, contentType: 'text/plain; charset=utf-8', body: 'var S_Finance_bankuai_' + kind + ' = ' + JSON.stringify(rows) + ';'});
  }

  if (host === 'qt.gtimg.cn') {
    return route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=gbk',
      body: buildTencentQuoteBody(reqUrl),
    });
  }

  if (host.includes('linkdiary.cn')) {
    const p = u.pathname.toLowerCase();
    if (p.includes('trade-data-list')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/plain; charset=utf-8',
        body: TRADING_DATES.join(','),
      });
    }
    let codeList = ['sh600900', 'sz300476', 'sh600426', 'sz000001', 'sh601318', 'sh600519'];
    if (p.includes('us_list')) codeList = ['105.AAPL', '105.MSFT'];
    else if (p.includes('hk_list')) codeList = ['00700', '09988'];
    else if (p.includes('fund_list')) codeList = ['sh510300', 'sz159915'];
    return route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({ success: true, list: codeList }),
    });
  }

  if (host.includes('ifzq.gtimg.cn')) {
    const param = u.searchParams.get('param') || u.searchParams.get('code') || 'sh600900';
    const sym = param.split(',')[0] || 'sh600900';
    const dayBars = TRADING_DATES.slice(-20).map((dt, idx) => [
      dt,
      (27.5 + idx * 0.05).toFixed(2),
      (27.7 + idx * 0.05).toFixed(2),
      (28.0 + idx * 0.05).toFixed(2),
      (27.3 + idx * 0.05).toFixed(2),
      String(100000 + idx * 1200),
    ]);
    return route.fulfill({
      status: 200,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify({
        code: 0,
        msg: '',
        data: {
          [sym]: {
            qfqday: dayBars,
            day: dayBars,
            data: { data: ['0930 28.20 1000 2820000', '1500 28.50 1200 3420000'], date: '20261113' },
            qt: { [sym]: ['1', 'Demo', sym.slice(-6), '28.50', '28.20'] },
          },
        },
      }),
    });
  }

  const klineRows = TRADING_DATES.map((dt, idx) => {
    const open = (26.8 + idx * 0.03).toFixed(2);
    const close = (26.95 + idx * 0.03).toFixed(2);
    const high = (27.15 + idx * 0.03).toFixed(2);
    const low = (26.65 + idx * 0.03).toFixed(2);
    const vol = 90000 + idx * 1000;
    const amt = Math.round(vol * 28);
    return `${dt},${open},${close},${high},${low},${vol},${amt},1.85,0.56,0.15,0.42`;
  });

  const payload = {
    rc: 0,
    rt: 6,
    data: {
      code: '600900',
      name: 'Demo',
      total: 1,
      diff: [],
      klines: klineRows,
      trends: ['2026-11-13 09:30,28.20,28.20,28.20,28.20,1000,28200,28.20'],
    },
    result: { pages: 1, data: [] },
  };
  const cb = u.searchParams.get('callback') || u.searchParams.get('cb');
  if (cb) {
    return route.fulfill({
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      body: `${cb}(${JSON.stringify(payload)});`,
    });
  }
  return route.fulfill({
    status: 200,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(payload),
  });
}

async function settleAndAuditRoute(page, routeLabel, shotPath, overflowRoutes, renderErrors, crushedHeadingRoutes) {
  await page.waitForTimeout(700);
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const text = (document.body?.innerText || '').trim();
    const tabBar = document.querySelector('[aria-label="移动端主导航"]');
    const tabRect = tabBar ? tabBar.getBoundingClientRect() : null;
    const crushedHeadings = [];
    for (const h of Array.from(document.querySelectorAll('h1, h2, h3, h4'))) {
      const style = window.getComputedStyle(h);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const r = h.getBoundingClientRect();
      const lh = parseFloat(style.lineHeight) || 22;
      const hText = (h.innerText || '').trim();
      if (r.width > 0 && hText.length >= 3 && r.width < 48 && r.height > lh * 1.8) {
        crushedHeadings.push({ text: hText.slice(0, 24), w: Math.round(r.width), h: Math.round(r.height) });
      }
    }
    return {
      innerWidth: window.innerWidth,
      scrollWidth: doc.scrollWidth,
      textLen: text.length,
      hasRenderError: text.includes('Render error:') || text.includes('Route error:'),
      snippet: text.slice(0, 120),
      tabBottom: tabRect ? Math.round(tabRect.bottom) : null,
      crushedHeadings,
    };
  });

  if (metrics.scrollWidth > metrics.innerWidth + 2) {
    overflowRoutes.push({
      route: routeLabel,
      scrollWidth: metrics.scrollWidth,
      innerWidth: metrics.innerWidth,
    });
  }
  if (metrics.hasRenderError || metrics.textLen < 12) {
    renderErrors.push({ route: routeLabel, ...metrics });
  }
  if (metrics.crushedHeadings.length > 0) {
    crushedHeadingRoutes.push({ route: routeLabel, crushedHeadings: metrics.crushedHeadings });
  }
  await page.screenshot({ path: shotPath, fullPage: false });
  return metrics;
}


/** R14: prove observation cards fit between fixed chrome and both ends of
 * their existing horizontally scrollable tables can actually be reached.
 * A visible DOM node / page-width check alone is not visual evidence. */
async function captureObservationWithoutChrome(locator, shotPath) {
  await locator.evaluate(el => {
    el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
    const header = document.querySelector('header');
    const nav = document.querySelector('[aria-label="移动端主导航"]');
    if (!header || !nav) throw new Error('R14 missing fixed chrome');
    const safeTop = Math.max(0, header.getBoundingClientRect().bottom);
    const safeBottom = Math.min(innerHeight, nav.getBoundingClientRect().top);
    const rect = el.getBoundingClientRect();
    const target = safeTop + (safeBottom - safeTop - rect.height) / 2;
    window.scrollBy({top: rect.top - target, behavior:'instant'});
  });
  const audit = await locator.evaluate(el => {
    const header = document.querySelector('header');
    const nav = document.querySelector('[aria-label="移动端主导航"]');
    const table = el.querySelector('table');
    const wrapper = table?.parentElement;
    const headers = table?.querySelectorAll('thead th');
    if (!header || !nav || !wrapper || !headers?.length) throw new Error('R14 missing observation table');
    const bounds = () => {
      const r = el.getBoundingClientRect();
      const safeTop = Math.max(0, header.getBoundingClientRect().bottom);
      const safeBottom = Math.min(innerHeight, nav.getBoundingClientRect().top);
      return {panelTop:r.top, panelBottom:r.bottom, safeTop, safeBottom,
        unobscured:r.top >= safeTop - 1 && r.bottom <= safeBottom + 1};
    };
    const visible = bounds();
    const extent = wrapper.scrollWidth - wrapper.clientWidth;
    const container = wrapper.getBoundingClientRect();
    wrapper.scrollLeft = 0;
    const first = headers[0].getBoundingClientRect();
    const reachedStart = Math.abs(wrapper.scrollLeft) <= 1 && first.left >= container.left - 2
      && first.left < container.right;
    wrapper.scrollLeft = wrapper.scrollWidth;
    const last = headers[headers.length - 1].getBoundingClientRect();
    const reachedEnd = extent > 2 && Math.abs(wrapper.scrollLeft - extent) <= 2
      && last.right <= container.right + 2 && last.right > container.left;
    wrapper.scrollLeft = 0;
    return {...visible, extent, reachedStart, reachedEnd};
  });
  if (!audit.unobscured || !audit.reachedStart || !audit.reachedEnd) {
    throw new Error('R14 observation visual access failed: ' + JSON.stringify(audit));
  }
  await locator.screenshot({path:shotPath, animations:'disabled'});
  const afterCapture = await locator.evaluate(el => {
    const r = el.getBoundingClientRect();
    const header = document.querySelector('header')?.getBoundingClientRect();
    const nav = document.querySelector('[aria-label="移动端主导航"]')?.getBoundingClientRect();
    return Boolean(header && nav && r.top >= Math.max(0, header.bottom) - 1
      && r.bottom <= Math.min(innerHeight, nav.top) + 1);
  });
  if (!afterCapture) throw new Error('R14 screenshot moved observation behind fixed chrome');
  return {...audit, afterCapture};
}

async function clickBottomTab(page, label) {
  const nav = page.locator('[aria-label="移动端主导航"]');
  await nav.getByText(label, { exact: true }).click();
}

async function clickMoreDrawerItem(page, label) {
  await clickBottomTab(page, '更多');
  const drawer = page.locator('[aria-label="更多功能导航"]');
  await drawer.waitFor({ state: 'visible', timeout: 8000 });
  await drawer.getByText(label, { exact: true }).click();
  await drawer.waitFor({ state: 'hidden', timeout: 8000 });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(args.outDir);
  fs.mkdirSync(outDir, { recursive: true });

  let initialDeviceToken = '';
  try {
    const prePairing = await fetch(`${args.baseUrl}/api/mobile/pairing`);
    if (prePairing.ok) {
      const preJson = await prePairing.json();
      initialDeviceToken = String(preJson?.device_token || '');
    }
  } catch {
    // Allow direct localhost usage without pairing endpoint
  }

  const executablePath = process.env.PW_EXECUTABLE_PATH || undefined;
  const browser = await chromium.launch({
    headless: true,
    ...(executablePath ? { executablePath } : {}),
  });
  let diagnosticPage;
  try {
  const context = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2.5,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
  });

  await context.addInitScript(
    ({ baseUrl, token }) => {
      window.CapacitorCustomPlatform = { name: 'android' };
      try {
        const existing = window.localStorage.getItem('tz.mobile.connection.v1');
        if (!existing) {
          window.localStorage.setItem(
            'tz.mobile.connection.v1',
            JSON.stringify({
              lanUrl: baseUrl,
              remoteUrl: '',
              deviceToken: token,
              autoWebBundleSync: false,
            })
          );
        }
      } catch {
        // Ignore storage init restriction
      }
    const applySafeArea = () => {
      if (document.documentElement) {
        document.documentElement.style.setProperty('--safe-top', '38px');
        document.documentElement.style.setProperty('--safe-bottom', '24px');
      }
    };
    applySafeArea();
    if (!document.documentElement) {
      try {
        new MutationObserver((_, obs) => {
          if (document.documentElement) {
            applySafeArea();
            obs.disconnect();
          }
        }).observe(document, { childList: true });
      } catch {
        // Fallback handled by DOMContentLoaded listener below
      }
    }
    window.addEventListener('DOMContentLoaded', applySafeArea, { once: true });
    try {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async () => undefined, readText: async () => '' },
        configurable: true,
      });
    } catch {
      // Ignore if read-only in strict context
    }
  },
  { baseUrl: args.baseUrl, token: initialDeviceToken });

  const marketFixtureAudit = {krScannerPosts: 0, krWorkstationReads: 0, cnBoardReads: 0, krQuotePosts: 0, krChartReads: 0, globalStockWorkstationReads: 0};
  await context.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'scanner.tradingview.com' && u.pathname === '/korea/scan' && route.request().method() === 'POST') marketFixtureAudit.krScannerPosts++;
    if (u.hostname === 'money.finance.sina.com.cn' && u.pathname === '/q/view/newFLJK.php') marketFixtureAudit.cnBoardReads++;
    if (u.hostname === 'scanner.tradingview.com' && u.pathname === '/global/scan' && route.request().method() === 'POST' && (route.request().postDataJSON()?.symbols?.tickers ?? []).includes('KRX:005930')) marketFixtureAudit.krQuotePosts++;
    if (u.hostname === 'query1.finance.yahoo.com' && u.pathname === '/v8/finance/chart/005930.KS') marketFixtureAudit.krChartReads++;
    if (['/api/market/global/quotes', '/api/market/global/chart'].includes(u.pathname)) marketFixtureAudit.globalStockWorkstationReads++;
    if (u.pathname === '/api/market/global/overview' && u.searchParams.get('market') === 'kr') marketFixtureAudit.krWorkstationReads++;
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1') {
      return route.continue();
    }
    return handleExternalQuoteRoute(route);
  });

  const page = await context.newPage();
  diagnosticPage = page;
  const pageErrors = [];
  const consoleErrors = [];
  const expectedHistoryUnavailable = [];
  const expectedHistoryConsoleErrors = [];
  const isExpectedHistoryRequest = (url) => {
    try {
      const u = new URL(url);
      return u.origin === new URL(args.baseUrl).origin && u.pathname === '/api/quantstats/tearsheet'
        && u.searchParams.get('account_id') === 'FND-TIANTIAN-002';
    } catch { return false; }
  };
  const server5xx = [];
  const overflowRoutes = [];
  const renderErrors = [];
  const crushedHeadingRoutes = [];
  const screenshots = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      if (isExpectedHistoryRequest(msg.location().url) && /status of 422/.test(msg.text())) {
        expectedHistoryConsoleErrors.push(msg.text());
      } else {
        consoleErrors.push(msg.text());
      }
    }
  });
  page.on('response', (res) => {
    const u = new URL(res.url());
    if (isExpectedHistoryRequest(res.url()) && res.status() === 422) expectedHistoryUnavailable.push(res.url());
    if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && res.status() >= 500) {
      server5xx.push({ url: res.url(), status: res.status() });
    }
  });

  const visit = async (label, filename) => {
    const shotPath = path.join(outDir, filename);
    const metrics = await settleAndAuditRoute(page, label, shotPath, overflowRoutes, renderErrors, crushedHeadingRoutes);
    screenshots.push({ route: label, file: filename, ...metrics });
  };

  await page.goto(`${args.baseUrl}/expert`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[aria-label="移动端主导航"]', { timeout: 15000 });
  await page.waitForTimeout(800);
  await page.getByText('天天基金 (FND)').first().click();
  await page.waitForTimeout(300);
  await page.getByText('QuantStats 机构级报告').first().click();
  await page.getByText('真实共同历史不足或账户快照不一致，不以合成收益代替。').waitFor({ state: 'visible', timeout: 8000 });
  await page.getByText('300476 胜宏科技').first().click();
  await page.waitForTimeout(400);
  await visit('/expert', '01_expert.png');

  await page.getByText('组合 X-Ray 穿透').first().click();
  await page.locator('[data-testid="portfolio-xray-panel"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.getByText('UNATTRIBUTED_FUND_RESIDUAL').first().waitFor({ state: 'visible', timeout: 8000 });
  await visit('/expert#xray', '01b_expert_xray.png');

  await page.getByText('多空对抗视图').first().click();
  await page.locator('[data-testid="debate-synthesis-panel"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="debate-perspective-OPPORTUNITY_COST"]').waitFor({ state: 'visible', timeout: 8000 });
  await visit('/expert#debate', '01c_expert_debate.png');
  // R13: fixture-only mode echo and independent account version mismatch.
  await page.goto(`${args.baseUrl}/expert?symbol=600900&asset_type=STOCK&live_stock=true`, {waitUntil:'domcontentloaded'});
  await page.getByTestId('research-request-mode').filter({hasText:'显式最新股票观察请求'}).waitFor({state:'visible',timeout:10000});
  await page.getByRole('button',{name:'返回默认研究'}).click();
  await page.getByTestId('research-request-mode').filter({hasText:'默认研究入口'}).waitFor({state:'visible',timeout:10000});
  const mismatchedFundRoute = async route => {
    const response = await route.fetch();
    const payload = await response.json();
    payload.account_snapshots['FND-TIANTIAN-002'].snapshot_id = 'c'.repeat(64);
    await route.fulfill({response,json:payload});
  };
  await page.route('**/api/research/600900?asset_type=STOCK', mismatchedFundRoute);
  await page.goto(`${args.baseUrl}/expert?symbol=600900&asset_type=STOCK`, {waitUntil:'domcontentloaded'});
  await page.getByText('研究卡与账户快照不一致，请刷新工作台', {exact:false}).first().waitFor({state:'visible',timeout:10000});
  await page.unroute('**/api/research/600900?asset_type=STOCK', mismatchedFundRoute);


  await page.goto(`${args.baseUrl}/expert?symbol=600900&tab=opportunity`, { waitUntil: 'domcontentloaded' });
  const pendingComparison = page.locator('tr').filter({hasText: '[DEMO] 等待情景'});
  await pendingComparison.getByText('仅研究候选', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await pendingComparison.getByText('[DEMO] 比较期限未核验', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await pendingComparison.getByText('[DEMO] 缺独立证据', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  if (await pendingComparison.getByText('[DEMO] 不应展示的旧优势', {exact: true}).count()) {
    throw new Error('unadmitted comparison displayed an unsupported advantage');
  }
  const verifiedComparison = page.locator('tr').filter({hasText: '沪深300ETF(基准)'});
  await verifiedComparison.getByText('已核验可比', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  const detail = verifiedComparison.getByTestId('comparison-verified-details');
  await detail.getByText('[DEMO] 同期限同基准等额配置', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await detail.getByText('候选优势：预期净收益更高', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await detail.getByText('替代优势：下行风险更低；流动性成本更低；组合边际风险更低', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  const metricText = await detail.innerText();
  for (const value of ['候选 4% / 替代 3%', '候选 5% / 替代 2%', '候选 10 bps / 替代 5 bps', '候选 2% / 替代 1%']) {
    if (!metricText.includes(value)) throw new Error('verified numeric comparison missing: ' + value);
  }
  if (await pendingComparison.getByTestId('comparison-verified-details').count()
      || await pendingComparison.getByText('[DEMO] 不应展示的旧候选优势', {exact: true}).count()) {
    throw new Error('unadmitted numeric comparison leaked');
  }
  const legacyComparison = page.locator('tr').filter({hasText: '[DEMO] 旧版可比标记'});
  await legacyComparison.getByText('仅研究候选', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await legacyComparison.getByText('缺少一致的四维比较数值或口径，已扣留旧优势', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  if (await legacyComparison.getByTestId('comparison-verified-details').count()) throw new Error('legacy flag promoted without evidence');
  console.log('Synthetic comparison UI: verified numbers and both directions visible; pending and legacy rows withheld');

  await page.goto(`${args.baseUrl}/expert?symbol=600900&tab=backtest`, { waitUntil: 'domcontentloaded' });
  const cashResearch = page.getByTestId('cash-execution-research');
  await cashResearch.getByText('[DEMO] 合成UI测试，非真实成交').waitFor({state: 'visible', timeout: 8000});
  await cashResearch.getByText('N/A / 0', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await cashResearch.scrollIntoViewIfNeeded();
  await visit('/expert#cash-execution-scenario', '01d_expert_backtest.png');
  await cashResearch.screenshot({path: path.join(outDir, '01d_cash_execution_module.png')});
  screenshots.push({route: '/expert#cash-execution-scenario-module', file: '01d_cash_execution_module.png', scope: 'LOCATOR_SCREENSHOT'});
  await page.goto(`${args.baseUrl}/expert?symbol=300476&tab=backtest`, { waitUntil: 'domcontentloaded' });
  await cashResearch.getByText('[DEMO] 缺少完整历史交易状态').waitFor({state: 'visible', timeout: 8000});
  if (await cashResearch.getByText('模拟成交 / 阻断订单', {exact: true}).count() !== 0) {
    throw new Error('blocked cash research displayed simulated fills');
  }
  await cashResearch.scrollIntoViewIfNeeded();
  await visit('/expert#cash-execution-blocked', '01e_expert_backtest_blocked.png');
  await cashResearch.screenshot({path: path.join(outDir, '01e_cash_execution_blocked_module.png')});
  screenshots.push({route: '/expert#cash-execution-blocked-module', file: '01e_cash_execution_blocked_module.png', scope: 'LOCATOR_SCREENSHOT'});

  await clickBottomTab(page, '市场');
  await page.locator('[data-testid="markets-selector-kr"]').click();
  await page.locator('[data-testid="markets-view-rankings"]').click();
  await page.getByText('三星电子').first().waitFor({ state: 'visible', timeout: 8000 });
  if (marketFixtureAudit.krScannerPosts < 2 || marketFixtureAudit.krWorkstationReads !== 0) {
    throw Error('KR independent route fixture failed: ' + JSON.stringify(marketFixtureAudit));
  }
  console.log('SYNTHETIC_INDEPENDENT_MARKET_ROUTE', JSON.stringify(marketFixtureAudit));
  await visit('/markets', '06_markets_kr.png');
  await page.locator('[data-testid="markets-selector-cn"]').click();

  await clickBottomTab(page, '自选');
  await visit('/watchlist', '04_watchlist.png');

  await clickBottomTab(page, '市场');
  await page.locator('[data-testid="markets-selector-cn"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="markets-selector-cn"]').click();
  const mobileCnHeatmap = page.locator('canvas').first();
  await mobileCnHeatmap.waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(420);
  const mobileCnBox = await mobileCnHeatmap.boundingBox();
  if (!mobileCnBox || mobileCnBox.height < 380) {
    renderErrors.push({
      route: '/markets#mobile-cn-heatmap',
      reason: `mobile CN heatmap height too small: ${mobileCnBox ? Math.round(mobileCnBox.height) : 0}`,
    });
  }
  await visit('/markets', '04b_markets_cn_heatmap.png');

  await page.locator('[data-testid="markets-selector-kr"]').click();
  await page.waitForTimeout(380);
  await visit('/markets#kr', '04c_markets_kr_heatmap.png');
  await page.locator('[data-testid="markets-selector-cn"]').click();

  await page.locator('[data-testid="theme-switcher-trigger"]').click();
  const sheetLoc = page.locator('[data-testid="theme-switcher-sheet"]');
  await sheetLoc.waitFor({ state: 'visible', timeout: 6000 });
  await page.locator('[data-testid="theme-preset-crimson-silk"]').click();
  await page.locator('[data-testid="theme-density-compact"]').click();
  await page.waitForTimeout(350);
  const sheetBox = await sheetLoc.boundingBox();
  if (!sheetBox || sheetBox.width > 412.5 || sheetBox.y < 80) {
    renderErrors.push({ route: '#mobile-theme-sheet', reason: 'mobile theme sheet geometry out of bounds', sheetBox });
  }
  await page.screenshot({ path: path.join(outDir, '14_mobile_theme_sheet.png'), fullPage: false });
  await page.locator('[aria-label="关闭主题抽屉"]').click();
  await sheetLoc.waitFor({ state: 'hidden', timeout: 6000 });

  await clickBottomTab(page, '自选');
  await visit('/watchlist#crimson', '15_mobile_watchlist_crimson.png');

  await page.locator('[data-testid="theme-switcher-trigger"]').click();
  await sheetLoc.waitFor({ state: 'visible', timeout: 6000 });
  await page.locator('[data-testid="theme-preset-obsidian-pro"]').click();
  await page.locator('[data-testid="theme-density-comfortable"]').click();
  await page.locator('[aria-label="关闭主题抽屉"]').click();
  await sheetLoc.waitFor({ state: 'hidden', timeout: 6000 });


  // Mobile projection acceptance: real clicks, scope isolation and reload persistence.
  await clickBottomTab(page, '市场');
  await page.locator('[data-font-scope="markets"]').waitFor({state:'visible',timeout:8000});
  const scopeFontSize = () => page.locator('[data-font-scope="markets"]').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const baselineFont = await scopeFontSize();
  const fontTrigger = page.getByTestId('global-font-trigger');
  await fontTrigger.click();
  const fontPopover = page.getByTestId('global-font-popover');
  await fontPopover.waitFor({state:'visible',timeout:8000});
  const initialFontBox = await fontPopover.boundingBox();
  if (!initialFontBox || initialFontBox.x < -1 || initialFontBox.x + initialFontBox.width > 413 ||
      initialFontBox.y < 38 || initialFontBox.y + initialFontBox.height > 915) {
    throw Error('font popover exceeds mobile safe viewport: ' + JSON.stringify(initialFontBox));
  }
  await fontPopover.getByRole('button',{name:/舒适.*115%/}).click();
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--font-scale') === '1.15');
  const globalFont = await scopeFontSize();
  if (Math.abs(globalFont / baselineFont - 1.15) > 0.02) throw Error('global font token did not scale');
  await fontPopover.getByTestId('font-scale-markets').getByRole('button',{name:'放大当前区域字体'}).click();
  await page.waitForFunction(() => document.querySelector('[data-font-scope="markets"]')?.style.getPropertyValue('--local-font-scale') === '1.05');
  const localFont = await scopeFontSize();
  if (Math.abs(localFont / globalFont - 1.05) > 0.02) throw Error('market-local font token did not scale');
  await page.screenshot({path:path.join(outDir,'16_font_controls.png'),fullPage:false,animations:'disabled'});
  await page.keyboard.press('Escape');
  await fontPopover.waitFor({state:'hidden',timeout:6000});
  await visit('/markets#font115-local105','17_market_font_scaled.png');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--font-scale') === '1.15' &&
    document.querySelector('[data-font-scope="markets"]')?.style.getPropertyValue('--local-font-scale') === '1.05');
  const persistedFont = await scopeFontSize();
  if (Math.abs(persistedFont-localFont)>0.2) throw Error('font size did not persist on reload');
  await clickBottomTab(page,'自选');
  await page.waitForFunction(() => document.querySelector('[data-font-scope="watchlist"]')?.style.getPropertyValue('--local-font-scale') === '1');
  const watchFont = await page.locator('[data-font-scope="watchlist"]').evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  if (Math.abs(watchFont-globalFont)>0.2) throw Error('market scope leaked to watchlist');
  await clickBottomTab(page,'市场');
  await page.waitForFunction(() => document.querySelector('[data-font-scope="markets"]')?.style.getPropertyValue('--local-font-scale') === '1.05');
  await page.getByTestId('global-font-trigger').click();
  await fontPopover.getByRole('button',{name:'全部还原'}).click();
  await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--font-scale') === '1' &&
    document.querySelector('[data-font-scope="markets"]')?.style.getPropertyValue('--local-font-scale') === '1');
  await page.keyboard.press('Escape');
  await fontPopover.waitFor({state:'hidden',timeout:6000});
  const resetFont = await scopeFontSize();
  if (Math.abs(resetFont-baselineFont)>0.2) throw Error('font reset failed');
  const fontScaleCheck = {baselineFont,globalFont,localFont,persistedFont,watchFont,resetFont,initialFontBox,passed:true};
  console.log('Mobile font scaling evidence:',JSON.stringify(fontScaleCheck));

  await clickBottomTab(page, '更多');
  await page.locator('[aria-label="更多功能导航"]').waitFor({ state: 'visible', timeout: 8000 });
  await visit('more-drawer', '05_more_drawer.png');
  await page.locator('[aria-label="关闭更多导航"]').click();
  await page.locator('[aria-label="更多功能导航"]').waitFor({ state: 'hidden', timeout: 8000 });

  await clickMoreDrawerItem(page, '多资产雷达');
  await visit('/expert-radar', '02_radar.png');
  const coverage = page.getByTestId('market-coverage-observation');
  await coverage.getByText('1 / 0（仅样本内）', {exact:true}).waitFor({state:'visible', timeout:8000});
  await coverage.getByText(/A股：未知/).waitFor({state:'visible', timeout:8000});
  await coverage.getByText(/非真实市场数据/).waitFor({state:'visible', timeout:8000});
  const coverageVisual = await captureObservationWithoutChrome(coverage, path.join(outDir,'02b_coverage_synthetic.png'));
  screenshots.push({route:'/expert-radar#coverage',file:'02b_coverage_synthetic.png',scope:'LOCATOR_VISUAL_ACCESS',visual:coverageVisual});
  await page.getByText('预测与复盘', {exact:true}).click();
  const prediction=page.getByTestId('prediction-observation');
  await prediction.getByText('0 / 1',{exact:true}).waitFor({state:'visible',timeout:8000});
  await prediction.getByText('UNAVAILABLE',{exact:true}).waitFor({state:'visible',timeout:8000});
  await prediction.getByText(/可评估数量未知/).waitFor({state:'visible',timeout:8000});
  await prediction.getByText('未知',{exact:true}).waitFor({state:'visible',timeout:8000});
  const predictionVisual = await captureObservationWithoutChrome(prediction, path.join(outDir,'02c_prediction_synthetic.png'));
  screenshots.push({route:'/expert-radar#prediction',file:'02c_prediction_synthetic.png',scope:'LOCATOR_VISUAL_ACCESS',visual:predictionVisual});

  await clickBottomTab(page, '总览');
  await visit('/', '03_dashboard.png');

  await clickMoreDrawerItem(page, '信号扫描');
  await visit('/scanner', '09_scanner.png');

  await clickMoreDrawerItem(page, '尾盘选股');
  await visit('/eod-picker', '10_eod_picker.png');
  await page.getByText('历史参考价验证', {exact: true}).click();
  await page.getByText('方案参考价观察', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await page.getByText('T+3 收盘上涨占比', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await page.getByText('观察 0/1', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  const t3Card = page.getByText('T+3 收盘上涨占比', {exact: true}).locator('..');
  await t3Card.getByText('N/A', {exact: true}).waitFor({state: 'visible', timeout: 8000});
  await page.getByText('方案参考价观察', {exact: true}).scrollIntoViewIfNeeded();
  await visit('/eod-picker#reference-observations', '10b_eod_reference.png');

  await page.goto(`${args.baseUrl}/s/sh600900`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[aria-label="移动端主导航"]', { timeout: 15000 });
  await page.locator('[data-testid="minesweeper-toggle-btn"]').waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('[data-testid="minesweeper-toggle-btn"]').click();
  await page.locator('[data-testid="minesweeper-expanded-list"]').waitFor({ state: 'visible', timeout: 8000 });
  await visit('/s/sh600900', '11_stock_detail.png');

  await page.goto(`${args.baseUrl}/s/kr005930`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[aria-label="移动端主导航"]', { timeout: 15000 });
  await page.getByText('全球个股信息').waitFor({ state: 'visible', timeout: 8000 });
  await page.getByText('Samsung Electronics', {exact: true}).first().waitFor({state: 'visible', timeout: 8000});
  await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some(c => c.width > 0 && c.height > 0), {timeout: 8000});
  if (marketFixtureAudit.krQuotePosts < 1 || marketFixtureAudit.krChartReads < 1 || marketFixtureAudit.globalStockWorkstationReads !== 0) throw Error('KR independent stock fixture failed: ' + JSON.stringify(marketFixtureAudit));
  console.log('SYNTHETIC_INDEPENDENT_STOCK_ROUTE', JSON.stringify(marketFixtureAudit));
  await visit('/s/kr005930', '11b_stock_kr.png');

  await clickMoreDrawerItem(page, '设置与简报');
  await page.locator('[data-testid="scheduler-readonly-banner"]').waitFor({ state: 'visible', timeout: 8000 });
  const mobileSchedEditableCount = await page.locator('[data-testid="scheduler-desktop-form"]').count();
  if (mobileSchedEditableCount !== 0) {
    renderErrors.push({ route: '/settings#m5', reason: `mobile exposed ${mobileSchedEditableCount} writable scheduler form(s)` });
  }
  await page.locator('[data-testid="settings-segment-tabs"]').getByText('手机直连与OTA').click();
  await page.getByText('移动端连接与界面热更新').waitFor({ state: 'visible', timeout: 8000 });
  await visit('/settings', '12_settings.png');

  // Synthetic backend bundle: inspect actual IndexedDB across reload and clear.
  const fixtureKeys = ['/api/research/TEST_OFFLINE_STOCK?asset_type=stock', '/api/research/TEST_OFFLINE_FUND?asset_type=fund'];
  await page.route('**/api/mobile/offline-bundle', route => route.fulfill({ json: {
    bundle_version: 1, generated_at: new Date(Date.now()-1000).toISOString(), research_only: true,
    execution_allowed: false, backend_commit: null, skipped_count: 0, entry_count: 2,
    entries: Object.fromEntries(fixtureKeys.map((k,i)=>[k,{synthetic:true, index:i}]))
  }}));
  const inspectFixtures = () => page.evaluate(async keys => {
    const db = await new Promise((resolve,reject)=>{ const req=indexedDB.open('tz_offline_snapshots_v2',1);
      req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error); });
    try {
      const rows = await new Promise((resolve,reject)=>{ const req=db.transaction('snapshots','readonly').objectStore('snapshots').getAll();
        req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error); });
      return rows.filter(r=>keys.includes(r.key)).map(r=>({key:r.key,scope:r.scope,synthetic:r.payload?.synthetic===true}));
    } finally {db.close();}
  },fixtureKeys);
  await page.getByRole('button',{name:'同步研究成果',exact:true}).click();
  await page.getByText('已保存 2 项研究快照',{exact:true}).waitFor({timeout:15000});
  const beforeReload = await inspectFixtures();
  await page.locator('[data-testid="offline-sync-settings"]').screenshot({path:path.join(outDir,'18_offline_sync.png')});
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('[data-testid="settings-segment-tabs"]').getByText('手机直连与OTA').click();
  await page.locator('[data-testid="offline-sync-stats"]').waitFor({state:'visible'});
  const afterReload = await inspectFixtures();
  await page.evaluate(()=>localStorage.setItem('synthetic-public-market-sentinel','keep'));
  await page.getByRole('button',{name:'清除研究快照',exact:true}).click();
  let afterClear=await inspectFixtures();
  for(let i=0;i<20&&afterClear.length;i++){await page.waitForTimeout(100);afterClear=await inspectFixtures();}
  const sentinel=await page.evaluate(()=>localStorage.getItem('synthetic-public-market-sentinel'));
  const offlineSyncCheck={beforeReload,afterReload,afterClear,sentinel,passed:
    beforeReload.length===2 && afterReload.length===2 &&
    beforeReload.every(r=>r.synthetic&&r.scope===beforeReload[0].scope) &&
    afterReload.every(r=>r.synthetic&&r.scope===beforeReload[0].scope) &&
    afterClear.length===0&&sentinel==='keep'};
  if(!offlineSyncCheck.passed) throw new Error('IndexedDB offline sync verification failed');
  console.log(JSON.stringify({offlineSyncCheck}));
  await page.unroute('**/api/mobile/offline-bundle');

  const pairingResp = await fetch(`${args.baseUrl}/api/mobile/pairing`);
  const pairingJson = await pairingResp.json();
  await page.locator('#mobile-pairing-input').fill(pairingJson.pairing_code);
  await page.getByRole('button', { name: '导入并连接' }).click();
  const toastLoc = page.locator('[data-testid="toast-item"]').filter({hasText:'配对验证通过'}).first();
  await toastLoc.waitFor({ state: 'visible', timeout: 8000 });
  await page.waitForTimeout(250);
  const toastBox = await toastLoc.boundingBox();
  const toastText = await toastLoc.innerText();
  await page.screenshot({ path: path.join(outDir, '13_settings_toast.png'), fullPage: false });

  const toastSafeOk = Boolean(
    toastBox &&
      toastBox.y >= 38 &&
      toastBox.x >= 0 &&
      toastBox.x + toastBox.width <= 412.5 &&
      toastBox.width <= 400
  );
  screenshots.push({
    route: '/settings#toast',
    file: '13_settings_toast.png',
    toastSafeOk,
  });

  // A clean unpaired Android context must preserve access to ordinary market pages
  // without showing a full-page connection warning. No workstation data is fetched.
  const isolated = await browser.newContext({viewport: {width: 412, height: 915}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN'});
  await isolated.addInitScript(() => {
    window.CapacitorCustomPlatform = {name:'android'};
    localStorage.setItem('tz.mobile.connection.v1', JSON.stringify({lanUrl:'',remoteUrl:'',deviceToken:'',autoWebBundleSync:false}));
    localStorage.setItem('tz.active.global.market.v1','kr');
  });
  await isolated.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin === new URL(args.baseUrl).origin) return route.continue();
    return handleExternalQuoteRoute(route);
  });
  const isolatedPage = await isolated.newPage();
  diagnosticPage = isolatedPage;
  const disclosureCheck = {watchlist:false, market:false, source:false, actions:false};
  await isolatedPage.goto(args.baseUrl + '/watchlist', {waitUntil:'domcontentloaded'});
  const conn = isolatedPage.getByTestId('mobile-connection-details');
  await conn.waitFor({state:'visible',timeout:8000});
  const compact = async locator => locator.evaluate(el => !el.open && el.getBoundingClientRect().height <= 36 && getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)');
  if (!await compact(conn)) throw Error('offline connection notice is not compact and neutral');
  disclosureCheck.watchlist = true;
  await isolatedPage.screenshot({path:path.join(outDir,'19_watchlist_connection_compact.png')});
  await conn.locator('summary').click();
  await conn.getByRole('button',{name:'重连主机'}).waitFor({state:'visible',timeout:5000});
  await conn.getByRole('button',{name:'配对设置'}).waitFor({state:'visible',timeout:5000});
  await conn.getByText('研究快照：',{exact:false}).waitFor({state:'visible',timeout:5000});
  disclosureCheck.actions = true;
  await conn.locator('summary').click();
  await isolatedPage.goto(args.baseUrl + '/markets',{waitUntil:'domcontentloaded'});
  await isolatedPage.getByTestId('markets-selector-kr').click();
  const source = isolatedPage.getByTestId('outer-market-source');
  await source.waitFor({state:'visible',timeout:8000});
  if (!await compact(conn) || !await compact(source)) throw Error('mobile market disclosures are not compact');
  disclosureCheck.market = true;
  await isolatedPage.screenshot({path:path.join(outDir,'20_market_source_compact.png')});
  await source.locator('summary').click();
  const sourceInfo = await source.locator('div').innerText();
  if (!(await source.locator('div').isVisible()) || !sourceInfo.trim()) throw Error('source disclosure missing');
  disclosureCheck.source = true;
  await isolatedPage.screenshot({path:path.join(outDir,'21_market_source_expanded.png')});
  console.log('COMPACT_DISCLOSURE_REPORT',JSON.stringify(disclosureCheck));

  // Fresh import, secondary-address retention, and a protected endpoint denial:
  // a reachable /api/health must never count as successful pairing.
  let permitPairing = true, protectedReads = 0, deniedReads = 0;
  await isolatedPage.route('**/api/mobile/app-release/latest', route => {
    const valid = route.request().headers()['authorization'] === 'Bearer ' + pairingJson.device_token;
    if (!valid || !permitPairing) {
      deniedReads++;
      return route.fulfill({status:401,json:{detail:'Synthetic authorization denied'}});
    }
    protectedReads++;
    return route.fulfill({status:200,json:{available:false,reason:'synthetic_no_apk'}});
  });
  await isolatedPage.goto(args.baseUrl + '/settings',{waitUntil:'domcontentloaded'});
  await isolatedPage.locator('[data-testid="settings-segment-tabs"]').getByText('手机直连与OTA').click();
  const testLan = pairingJson.lan_url;
  const secondaryLan = 'http://127.0.0.1:1';
  await isolatedPage.locator('#mobile-pairing-input').fill(JSON.stringify({v:1,lan_url:testLan,lan_urls:[testLan,secondaryLan],remote_url:'',device_token:pairingJson.device_token}));
  await isolatedPage.getByRole('button',{name:'导入并连接'}).click();
  await isolatedPage.waitForFunction(({base,secondary}) => {
    const cfg = JSON.parse(localStorage.getItem('tz.mobile.connection.v1') || '{}');
    return cfg.lanUrl === base && cfg.lanUrls?.includes(secondary);
  },{base:testLan,secondary:secondaryLan},{timeout:8000});
  // Import rotates the provider's pairing scope and remounts Settings. Verify
  // the authenticated read in the new instance before testing explicit retest.
  const retest = isolatedPage.getByRole('button',{name:'保存并重测双通道'});
  await retest.waitFor({state:'visible',timeout:8000});
  await isolatedPage.waitForFunction(() => document.querySelector('[aria-label="移动端主导航"]') !== null,undefined,{timeout:5000});
  await retest.click();
  const verifiedToast = isolatedPage.locator('[data-testid="toast-item"]').filter({hasText:'配对验证通过'});
  await verifiedToast.first().waitFor({state:'visible',timeout:8000});
  const alternateRetained = await isolatedPage.evaluate(secondary => JSON.parse(localStorage.getItem('tz.mobile.connection.v1') || '{}').lanUrls?.includes(secondary) === true,secondaryLan);
  if (!alternateRetained || protectedReads < 1) throw Error('Imported alternate endpoint or protected read missing');
  // Wait only for the old success toast to disappear; then force a genuine denial.
  await verifiedToast.first().waitFor({state:'hidden',timeout:6000});
  permitPairing = false;
  await retest.click();
  await isolatedPage.locator('[data-testid="toast-item"]').filter({hasText:'配对令牌验证失败'}).first().waitFor({state:'visible',timeout:8000});
  if (await verifiedToast.count() || deniedReads < 1) throw Error('Health-only pairing false success');
  const pairingAuthCheck = {passed:true,alternateRetained,protectedReads,deniedReads};
  console.log('MOBILE_PAIRING_AUTH_REPORT',JSON.stringify(pairingAuthCheck));
  await isolated.close();
  diagnosticPage = page;

  const report = {
    passed:
      pageErrors.length === 0 &&
      consoleErrors.length === 0 &&
      expectedHistoryUnavailable.length > 0 &&
      expectedHistoryConsoleErrors.length <= expectedHistoryUnavailable.length &&
      server5xx.length === 0 &&
      overflowRoutes.length === 0 &&
      renderErrors.length === 0 &&
      crushedHeadingRoutes.length === 0 &&
      toastSafeOk &&
      fontScaleCheck.passed &&
      offlineSyncCheck.passed &&
      Object.values(disclosureCheck).every(Boolean) &&
      pairingAuthCheck.passed &&
      screenshots.length >= 13,
    pageErrors,
    consoleErrors,
    expectedHistoryUnavailable,
    expectedHistoryConsoleErrors,
    server5xx,
    overflowRoutes,
    renderErrors,
    crushedHeadingRoutes,
    toastCheck: { ok: toastSafeOk, box: toastBox, text: toastText },
    fontScaleCheck,
    offlineSyncCheck,
    screenshots,
    marketFixtureAudit,
    disclosureCheck,
    pairingAuthCheck,
  };

  fs.writeFileSync(path.join(outDir, 'ui_report.json'), JSON.stringify(report, null, 2), 'utf-8');
  console.log(JSON.stringify(report, null, 2));

  if (!report.passed) {
    process.exitCode = 1;
  }
  } catch (error) {
    const evidence = { passed: false, failure: String(error), url: diagnosticPage?.url() ?? null };
    fs.writeFileSync(path.join(outDir, 'ui_failure.json'), JSON.stringify(evidence, null, 2));
    if (diagnosticPage && !diagnosticPage.isClosed()) {
      await diagnosticPage.screenshot({path: path.join(outDir, 'ui_failure.png'), timeout: 5000}).catch(() => undefined);
    }
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
