import { useContext, type CSSProperties } from 'react';
import type { FontScaleScope } from '@/types';
import { clampFontScale } from '@/services/storage';
import { AppSettingsContext } from './appSettingsContext';

export function useAppSettings() {
  const context = useContext(AppSettingsContext);
  if (!context) {
    throw new Error('useAppSettings must be used within AppSettingsProvider');
  }
  return context;
}

export function useFontScope(scope: FontScaleScope): {
  localScale: number;
  globalScale: number;
  effectiveScale: number;
  scopeProps: {
    'data-font-scope': FontScaleScope;
    style: CSSProperties;
  };
  setLocalScale: (next: number | null) => void;
  stepLocalScale: (delta: number) => void;
} {
  const context = useContext(AppSettingsContext);
  const globalScale = clampFontScale(context?.settings.fontScale?.global, 1);
  const localScale = clampFontScale(context?.settings.fontScale?.scopes?.[scope], 1);
  const effectiveScale = Math.round(globalScale * localScale * 100) / 100;

  return {
    localScale,
    globalScale,
    effectiveScale,
    scopeProps: {
      'data-font-scope': scope,
      style: { '--local-font-scale': String(localScale) } as CSSProperties,
    },
    setLocalScale: (next: number | null) => context?.setScopeFontScale(scope, next),
    stepLocalScale: (delta: number) => {
      const next = clampFontScale(localScale + delta, 1);
      context?.setScopeFontScale(scope, next);
    },
  };
}
