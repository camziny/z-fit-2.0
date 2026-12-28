import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { WeightUnit } from '@/utils/weights';

export type ThemeMode = 'light' | 'dark' | 'system';

type Preferences = {
  themeMode: ThemeMode;
  weightUnit: WeightUnit;
  restTimer: 'on' | 'off';
};

type PreferenceName = keyof Preferences;

const definitions: { [Name in PreferenceName]: { storageKey: string; values: Preferences[Name][] } } = {
  themeMode: { storageKey: 'z-fit-theme-mode', values: ['system', 'light', 'dark'] },
  weightUnit: { storageKey: 'z-fit-weight-unit', values: ['lbs', 'kg'] },
  restTimer: { storageKey: 'z-fit-rest-timer', values: ['on', 'off'] },
};

const defaults: Preferences = { themeMode: 'system', weightUnit: 'lbs', restTimer: 'on' };

type PreferencesContextValue = {
  preferences: Preferences;
  isLoaded: boolean;
  setPreference: <Name extends PreferenceName>(name: Name, value: Preferences[Name]) => Promise<void>;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

async function readPreference<Name extends PreferenceName>(name: Name): Promise<Preferences[Name]> {
  const { storageKey, values } = definitions[name];
  const stored = await AsyncStorage.getItem(storageKey);
  return values.find((value) => value === stored) ?? defaults[name];
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(defaults);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const [themeMode, weightUnit, restTimer] = await Promise.all([
          readPreference('themeMode'),
          readPreference('weightUnit'),
          readPreference('restTimer'),
        ]);
        setPreferences({ themeMode, weightUnit, restTimer });
      } catch (error) {
        console.warn('Failed to load preferences:', error);
      } finally {
        setIsLoaded(true);
      }
    };
    void load();
  }, []);

  const setPreference = useCallback<PreferencesContextValue['setPreference']>(async (name, value) => {
    setPreferences((current) => ({ ...current, [name]: value }));
    try {
      await AsyncStorage.setItem(definitions[name].storageKey, value);
    } catch (error) {
      console.warn('Failed to save preference:', error);
    }
  }, []);

  const contextValue = useMemo(
    () => ({ preferences, isLoaded, setPreference }),
    [preferences, isLoaded, setPreference],
  );

  return <PreferencesContext.Provider value={contextValue}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) {
    throw new Error('usePreferences must be used within PreferencesProvider');
  }
  return context;
}
