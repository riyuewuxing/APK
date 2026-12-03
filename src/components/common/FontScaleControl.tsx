import { useContext, useEffect, useRef, useState } from 'react';
import { RotateCcw, Type } from 'lucide-react';
import { AppSettingsContext } from '@/contexts/appSettingsContext';
import { clampFontScale, FONT_SCALE_MAX, FONT_SCALE_MIN } from '@/services/storage';
import { registerModalCloser } from '@/platform/modalStack';
import type { FontScaleScope } from '@/types';
import { triggerClickRipple } from './useClickRipple';
import { FONT_SCALE_PRESETS, FONT_SCOPE_ITEMS } from './fontScalePresets';
import styles from './FontScaleControl.module.css';

function formatPct(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

export function FontScaleControl({
  scope,
  label,
  compact = true,
}: {
  scope: FontScaleScope;
  label?: string;
  compact?: boolean;
}) {
  const ctx = useContext(AppSettingsContext);
  const localScale = clampFontScale(ctx?.settings.fontScale?.scopes?.[scope], 1);
  const globalScale = clampFontScale(ctx?.settings.fontScale?.global, 1);
  const isCustom = Math.abs(localScale - 1) >= 0.01;
  const effectivePct = Math.round(localScale * globalScale * 100);

  return (
    <div
      className={`${styles.inlineControl} ${compact ? styles.compact : ''}`}
      data-testid={`font-scale-${scope}`}
      title={`局部字号调节（当前综合 ${effectivePct}% = 全局 ${formatPct(globalScale)} × 局部 ${formatPct(localScale)}）`}
    >
      {label && <span className={styles.inlineLabel}>{label}</span>}
      <button
        type="button"
        className={styles.stepBtn}
        disabled={localScale <= FONT_SCALE_MIN}
        aria-label={`缩小${label || '当前区域'}字体`}
        onClick={(e) => {
          triggerClickRipple(e, 'tap');
          ctx?.setScopeFontScale(scope, clampFontScale(localScale - 0.05, 1));
        }}
      >
        A-
      </button>
      <button
        type="button"
        className={`${styles.pctBtn} ${isCustom ? styles.pctBtnCustom : ''}`}
        disabled={!isCustom}
        title={isCustom ? '点击恢复跟随全局字号' : '当前跟随全局字号'}
        onClick={() => ctx?.setScopeFontScale(scope, null)}
      >
        {formatPct(localScale)}
      </button>
      <button
        type="button"
        className={styles.stepBtn}
        disabled={localScale >= FONT_SCALE_MAX}
        aria-label={`放大${label || '当前区域'}字体`}
        onClick={(e) => {
          triggerClickRipple(e, 'tap');
          ctx?.setScopeFontScale(scope, clampFontScale(localScale + 0.05, 1));
        }}
      >
        A+
      </button>
    </div>
  );
}

export function GlobalFontControl() {
  const ctx = useContext(AppSettingsContext);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const globalScale = clampFontScale(ctx?.settings.fontScale?.global, 1);
  const scopes = ctx?.settings.fontScale?.scopes ?? {};
  const hasAnyOverride = Math.abs(globalScale - 1) >= 0.01 || Object.keys(scopes).length > 0;

  useEffect(() => {
    if (!open) return undefined;
    const unregister = registerModalCloser('global-font-popover', () => setOpen(false));
    const handlePointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unregister();
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={styles.popoverRoot}>
      <button
        type="button"
        className={`${styles.triggerBtn} ${hasAnyOverride ? styles.triggerBtnActive : ''}`}
        data-testid="global-font-trigger"
        aria-expanded={open}
        title={`字体大小设置（全局 ${formatPct(globalScale)}）`}
        onClick={(e) => {
          triggerClickRipple(e, 'tap');
          setOpen((prev) => !prev);
        }}
      >
        <Type size={15} />
        <span className={styles.triggerLabel}>字号</span>
        <span className={styles.triggerBadge}>{formatPct(globalScale)}</span>
      </button>

      {open && (
        <div className={styles.popover} role="dialog" aria-label="全局与局部字体大小设置" data-testid="global-font-popover">
          <div className={styles.popoverHeader}>
            <div>
              <strong>字体大小调整</strong>
              <small>一键调节全站，或按模块单独微调</small>
            </div>
            <button
              type="button"
              className={styles.resetAllBtn}
              disabled={!hasAnyOverride}
              onClick={() => ctx?.resetFontScales()}
              title="将全局与全部局部字号恢复为 100%"
            >
              <RotateCcw size={12} />
              全部还原
            </button>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHead}>
              <span>全局一键缩放</span>
              <strong>{formatPct(globalScale)}</strong>
            </div>
            <div className={styles.presetGrid}>
              {FONT_SCALE_PRESETS.map((preset) => {
                const active = Math.abs(globalScale - preset.value) < 0.01;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ''}`}
                    onClick={() => ctx?.setGlobalFontScale(preset.value)}
                  >
                    <span>{preset.label}</span>
                    <small>{formatPct(preset.value)}</small>
                  </button>
                );
              })}
            </div>
            <div className={styles.sliderRow}>
              <button
                type="button"
                className={styles.stepBtn}
                disabled={globalScale <= FONT_SCALE_MIN}
                onClick={() => ctx?.setGlobalFontScale(clampFontScale(globalScale - 0.05, 1))}
              >
                A-
              </button>
              <input
                type="range"
                min={Math.round(FONT_SCALE_MIN * 100)}
                max={Math.round(FONT_SCALE_MAX * 100)}
                step={5}
                value={Math.round(globalScale * 100)}
                aria-label="全局字号百分比滑块"
                onChange={(e) => ctx?.setGlobalFontScale(Number(e.target.value) / 100)}
              />
              <button
                type="button"
                className={styles.stepBtn}
                disabled={globalScale >= FONT_SCALE_MAX}
                onClick={() => ctx?.setGlobalFontScale(clampFontScale(globalScale + 0.05, 1))}
              >
                A+
              </button>
            </div>
          </div>

          <div className={styles.section}>
            <div className={styles.sectionHead}>
              <span>各模块局部独立缩放</span>
              <small>综合倍率 = 全局 × 局部</small>
            </div>
            <div className={styles.scopeList}>
              {FONT_SCOPE_ITEMS.map((item) => (
                <div key={item.scope} className={styles.scopeRow}>
                  <span className={styles.scopeName}>{item.label}</span>
                  <FontScaleControl scope={item.scope} compact />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
