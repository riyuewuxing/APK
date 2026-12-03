import type { FontScaleScope } from '@/types';

export function pageFontScope(path: string): FontScaleScope {
  if (/^\/s\/[^/]+$/.test(path) || /^\/boards\/(?:industry|concept)\/[^/]+$/.test(path)) return 'detail';
  if (['/markets','/heatmap','/rankings','/boards'].includes(path)) return 'markets';
  if (path === '/watchlist') return 'watchlist';
  if (['/expert','/expert-radar','/scanner'].includes(path)) return 'expert';
  if (['/','/eod-picker'].includes(path)) return 'portfolio';
  return 'chrome';
}
