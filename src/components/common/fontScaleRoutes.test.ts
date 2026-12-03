import { describe, expect, it } from 'vitest';
import { pageFontScope } from './fontScaleRoutes';

describe('public page font scopes', () => {
  it('binds market, detail, watchlist, expert, portfolio and settings routes', () => {
    for (const path of ['/markets','/heatmap','/rankings','/boards']) expect(pageFontScope(path)).toBe('markets');
    expect(pageFontScope('/boards/industry/BK0001')).toBe('detail');
    expect(pageFontScope('/s/sh600519')).toBe('detail');
    expect(pageFontScope('/watchlist')).toBe('watchlist');
    expect(pageFontScope('/expert-radar')).toBe('expert');
    expect(pageFontScope('/')).toBe('portfolio');
    expect(pageFontScope('/settings')).toBe('chrome');
  });
});
