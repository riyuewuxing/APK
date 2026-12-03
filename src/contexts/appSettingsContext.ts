import { createContext } from 'react';
import type { AppSettings, FontScaleScope } from '@/types';

export interface AppSettingsContextValue {
  settings: AppSettings;
  updateSettings: (updates: Partial<AppSettings>) => void;
  replaceSettings: (next: AppSettings) => void;
  getRefreshInterval: (key: keyof AppSettings['refreshInterval']) => number;
  setGlobalFontScale: (scale: number) => void;
  setScopeFontScale: (scope: FontScaleScope, scale: number | null) => void;
  resetFontScales: () => void;
}

export const AppSettingsContext = createContext<AppSettingsContextValue | null>(null);
