import type { FontScaleScope } from '@/types';

export const FONT_SCALE_PRESETS: ReadonlyArray<{ label: string; value: number }> = [
  { label: '紧凑', value: 0.9 },
  { label: '标准', value: 1.0 },
  { label: '舒适', value: 1.15 },
  { label: '大号', value: 1.3 },
  { label: '超大', value: 1.45 },
];

export const FONT_SCOPE_ITEMS: ReadonlyArray<{ scope: FontScaleScope; label: string }> = [
  { scope: 'expert', label: '专家工作台' },
  { scope: 'watchlist', label: '自选与预览' },
  { scope: 'detail', label: '个股与板块详情' },
  { scope: 'markets', label: '市场与热力排行' },
  { scope: 'portfolio', label: '组合尾盘与雷达' },
  { scope: 'chrome', label: '顶栏与侧边导航' },
];
