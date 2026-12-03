import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppSettingsContext } from './appSettingsContext';
import { clampFontScale, getSettings, saveSettings, sanitizeFontScale } from '@/services/storage';
import type { AppSettings, FontScaleScope } from '@/types';

const DEFAULT_REFRESH_INTERVALS: AppSettings['refreshInterval'] = {
  list: 15000,
  detail: 5000,
  heatmap: 10000,
};

interface AppSettingsProviderProps {
  children: ReactNode;
}

function mergeSettings(current: AppSettings, updates: Partial<AppSettings>): AppSettings {
  return {
    ...current,
    ...updates,
    fontScale: updates.fontScale
      ? {
          global: clampFontScale(updates.fontScale.global, current.fontScale.global),
          scopes: {
            ...current.fontScale.scopes,
            ...updates.fontScale.scopes,
          },
        }
      : current.fontScale,
    refreshInterval: {
      ...current.refreshInterval,
      ...updates.refreshInterval,
    },
    heatmapConfig: {
      ...current.heatmapConfig,
      ...updates.heatmapConfig,
    },
    indicatorConfig: {
      ...current.indicatorConfig,
      ...updates.indicatorConfig,
      macd: {
        ...current.indicatorConfig.macd,
        ...updates.indicatorConfig?.macd,
      },
      boll: {
        ...current.indicatorConfig.boll,
        ...updates.indicatorConfig?.boll,
      },
      kdj: {
        ...current.indicatorConfig.kdj,
        ...updates.indicatorConfig?.kdj,
      },
      dmi: {
        ...current.indicatorConfig.dmi,
        ...updates.indicatorConfig?.dmi,
      },
      sar: {
        ...current.indicatorConfig.sar,
        ...updates.indicatorConfig?.sar,
      },
      kc: {
        ...current.indicatorConfig.kc,
        ...updates.indicatorConfig?.kc,
      },
    },
  };
}

export function AppSettingsProvider({ children }: AppSettingsProviderProps) {
  const [settings, setSettings] = useState<AppSettings>(getSettings);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-color-mode',
      settings.colorMode === 'green-rise' ? 'green-rise' : ''
    );
  }, [settings.colorMode]);

  useEffect(() => {
    const scale = clampFontScale(settings.fontScale?.global, 1);
    document.documentElement.style.setProperty('--font-scale', String(scale));
  }, [settings.fontScale?.global]);

  const replaceSettings = useCallback((next: AppSettings) => {
    const normalized = { ...next, fontScale: sanitizeFontScale(next.fontScale) };
    setSettings(normalized);
    saveSettings(normalized);
  }, []);

  const updateSettings = useCallback((updates: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = mergeSettings(prev, updates);
      saveSettings(next);
      return next;
    });
  }, []);

  const setGlobalFontScale = useCallback((scale: number) => {
    const nextScale = clampFontScale(scale, 1);
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        fontScale: {
          ...prev.fontScale,
          global: nextScale,
        },
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const setScopeFontScale = useCallback((scope: FontScaleScope, scale: number | null) => {
    setSettings((prev) => {
      const nextScopes = { ...prev.fontScale.scopes };
      if (scale === null || Math.abs(clampFontScale(scale, 1) - 1) < 0.01) {
        delete nextScopes[scope];
      } else {
        nextScopes[scope] = clampFontScale(scale, 1);
      }
      const next: AppSettings = {
        ...prev,
        fontScale: {
          ...prev.fontScale,
          scopes: nextScopes,
        },
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetFontScales = useCallback(() => {
    setSettings((prev) => {
      const next: AppSettings = {
        ...prev,
        fontScale: { global: 1, scopes: {} },
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const getRefreshInterval = useCallback(
    (key: keyof AppSettings['refreshInterval']) => {
      const value = settings.refreshInterval[key];
      return value > 0 ? value : DEFAULT_REFRESH_INTERVALS[key];
    },
    [settings.refreshInterval]
  );

  const value = useMemo(
    () => ({
      settings,
      updateSettings,
      replaceSettings,
      getRefreshInterval,
      setGlobalFontScale,
      setScopeFontScale,
      resetFontScales,
    }),
    [settings, updateSettings, replaceSettings, getRefreshInterval, setGlobalFontScale, setScopeFontScale, resetFontScales]
  );

  return (
    <AppSettingsContext.Provider value={value}>
      {children}
    </AppSettingsContext.Provider>
  );
}
