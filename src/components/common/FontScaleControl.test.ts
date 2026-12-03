import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { AppSettingsContext, type AppSettingsContextValue } from '@/contexts/appSettingsContext';
import type { AppSettings } from '@/types';
import { FontScaleControl, GlobalFontControl } from './FontScaleControl';

function makeContextValue(global = 1, scopes: AppSettings['fontScale']['scopes'] = {}): AppSettingsContextValue {
  return {
    settings: {
      refreshInterval: { list: 0, detail: 5000, heatmap: 10000 },
      colorMode: 'red-rise',
      fontScale: { global, scopes },
      heatmapConfig: { dimension: 'industry', colorField: 'changePercent', sizeField: 'totalMarketCap', topK: 200 },
      indicatorConfig: {
        ma: [5, 10, 20, 60],
        macd: { short: 12, long: 26, signal: 9 },
        boll: { period: 20, stdDev: 2 },
        kdj: { period: 9, kPeriod: 3, dPeriod: 3 },
        rsi: [6, 12, 24],
        dmi: { period: 14, adxPeriod: 14 },
        sar: { afStart: 0.02, afIncrement: 0.02, afMax: 0.2 },
        kc: { emaPeriod: 20, atrPeriod: 10, multiplier: 2 },
      },
    },
    updateSettings: () => {},
    replaceSettings: () => {},
    getRefreshInterval: () => 5000,
    setGlobalFontScale: () => {},
    setScopeFontScale: () => {},
    resetFontScales: () => {},
  };
}

describe('FontScaleControl & GlobalFontControl', () => {
  it('renders local font scale controls with effective percentage tooltip', () => {
    const html = renderToStaticMarkup(
      createElement(
        AppSettingsContext.Provider,
        { value: makeContextValue(1.15, { ai: 1.2 }) },
        createElement(FontScaleControl, { scope: 'ai', label: 'AI 字号', compact: true })
      )
    );

    expect(html).toContain('data-testid="font-scale-ai"');
    expect(html).toContain('AI 字号');
    expect(html).toContain('120%');
    expect(html).toContain('全局 115% × 局部 120%');
  });

  it('renders global font trigger with active global scale badge', () => {
    const html = renderToStaticMarkup(
      createElement(
        AppSettingsContext.Provider,
        { value: makeContextValue(1.3, {}) },
        createElement(GlobalFontControl)
      )
    );

    expect(html).toContain('data-testid="global-font-trigger"');
    expect(html).toContain('字号');
    expect(html).toContain('130%');
  });
});
