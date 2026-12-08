/** Print choices that should stick between documents (not copies or page range). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';

import type { ColorMode, Quality } from '../printer/client';
import type { PaperKey } from '../printer/paper';

export interface PrintSettings {
  colorMode: ColorMode;
  quality: Quality;
  paper: PaperKey;
}

const STORAGE_KEY = 'printSettings.v1';

export const DEFAULT_SETTINGS: PrintSettings = {
  colorMode: 'color',
  quality: 'normal',
  paper: 'letter',
};

export function usePrintSettings(): [PrintSettings, (patch: Partial<PrintSettings>) => void] {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (raw) setSettings({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<PrintSettings>) });
      })
      .catch(() => undefined);
  }, []);

  const update = useCallback((patch: Partial<PrintSettings>) => {
    setSettings((current) => {
      const next = { ...current, ...patch };
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => undefined);
      return next;
    });
  }, []);

  return [settings, update];
}
