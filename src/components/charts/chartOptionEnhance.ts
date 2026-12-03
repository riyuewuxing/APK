/**
 * 全屏图表 option 增强：深拷贝 + 字号/边距/缩放适配（不改动卡片内已渲染 option）
 */

import type { EChartsReactProps } from 'echarts-for-react';

type ChartOption = EChartsReactProps['option'];

function cloneDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cloneDeep(item);
    }
    return out as T;
  }
  return value;
}

/** 递归抬升过小字号，保证全屏画布上的轴标签/图例可读 */
function bumpFontSize(node: unknown, minSize = 12): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => bumpFontSize(item, minSize));
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.fontSize === 'number' && obj.fontSize < minSize) {
    obj.fontSize = minSize;
  }
  for (const value of Object.values(obj)) {
    bumpFontSize(value, minSize);
  }
}

/**
 * 全屏增强：字号 >= 12、grid 留足边距、直角坐标系默认启用滚轮/滑块缩放。
 */
export function buildFullscreenOption(option: ChartOption): ChartOption {
  if (!option || typeof option !== 'object') return option;
  const next = cloneDeep(option) as Record<string, unknown>;
  bumpFontSize(next, 13);

  const textStyle = { ...((next.textStyle as Record<string, unknown> | undefined) ?? {}) };
  if (typeof textStyle.fontSize !== 'number' || textStyle.fontSize < 13) {
    textStyle.fontSize = 13;
  }
  next.textStyle = textStyle;

  const hasCartesian = Boolean(next.xAxis || next.yAxis);
  const rawGrid = next.grid;
  const grids = Array.isArray(rawGrid) ? rawGrid : rawGrid ? [rawGrid] : [];
  if (grids.length > 0) {
    next.grid = grids.map((grid) => {
      const item = { ...((grid as Record<string, unknown>) ?? {}) };
      item.containLabel = true;
      if (item.left == null) item.left = 64;
      if (item.right == null) item.right = 40;
      if (item.top == null) item.top = 56;
      if (item.bottom == null) item.bottom = 64;
      return item;
    });
  } else if (hasCartesian) {
    next.grid = { left: 64, right: 40, top: 56, bottom: 64, containLabel: true };
  }

  if (hasCartesian && !next.dataZoom) {
    next.dataZoom = [
      { type: 'inside', throttle: 60 },
      { type: 'slider', height: 16, bottom: 10, borderColor: 'transparent' },
    ];
  }
  return next as ChartOption;
}

function scaleFontNodes(node: unknown, scale: number): void {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    node.forEach((item) => scaleFontNodes(item, scale));
    return;
  }
  const obj = node as Record<string, unknown>;
  if (typeof obj.fontSize === 'number' && Number.isFinite(obj.fontSize)) {
    obj.fontSize = Math.max(10, Math.round(obj.fontSize * scale * 10) / 10);
  }
  for (const value of Object.values(obj)) {
    scaleFontNodes(value, scale);
  }
}

export function scaleChartOptionFonts(option: ChartOption, scale: number): ChartOption {
  if (!option || typeof option !== 'object' || !Number.isFinite(scale) || Math.abs(scale - 1) < 0.01) {
    return option;
  }
  const next = cloneDeep(option) as Record<string, unknown>;
  scaleFontNodes(next, scale);
  return next as ChartOption;
}

const MOBILE_TOOLTIP_WRAP_CSS =
  'max-width: min(252px, calc(100vw - 32px)); white-space: normal; word-break: break-word; box-sizing: border-box;';

function patchTooltipEntry(rawTooltip: unknown, mobile: boolean): unknown {
  if (!rawTooltip || typeof rawTooltip !== 'object' || Array.isArray(rawTooltip)) {
    return rawTooltip;
  }
  const entry = { ...(rawTooltip as Record<string, unknown>) };
  if (entry.confine === undefined) {
    entry.confine = true;
  }
  if (mobile) {
    const existingCss = typeof entry.extraCssText === 'string' ? entry.extraCssText.trim() : '';
    if (!/max-width\s*:/i.test(existingCss)) {
      entry.extraCssText = existingCss
        ? `${existingCss}${existingCss.endsWith(';') ? ' ' : '; '}${MOBILE_TOOLTIP_WRAP_CSS}`
        : MOBILE_TOOLTIP_WRAP_CSS;
    }
  }
  return entry;
}

/**
 * 约束 ECharts Tooltip 边界：默认开启 confine 避免贴边溢出，移动端额外限制最大宽度与换行。
 */
export function constrainChartTooltips(option: ChartOption, mobile: boolean): ChartOption {
  if (!option || typeof option !== 'object') return option;
  const next = { ...(option as Record<string, unknown>) };
  if (next.tooltip) {
    next.tooltip = Array.isArray(next.tooltip)
      ? next.tooltip.map((item) => patchTooltipEntry(item, mobile))
      : patchTooltipEntry(next.tooltip, mobile);
  } else if (mobile) {
    next.tooltip = { confine: true, extraCssText: MOBILE_TOOLTIP_WRAP_CSS };
  }
  return next as ChartOption;
}
