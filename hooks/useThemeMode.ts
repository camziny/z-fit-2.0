import { usePreferences, type ThemeMode } from '@/components/PreferencesProvider';
import { useColorScheme as useSystemColorScheme } from '@/hooks/useColorScheme';

export function useThemeMode() {
  const { preferences, setPreference, isLoaded } = usePreferences();
  const systemColorScheme = useSystemColorScheme();
  const { themeMode } = preferences;

  return {
    themeMode,
    setThemeMode: (mode: ThemeMode) => setPreference('themeMode', mode),
    effectiveColorScheme: themeMode === 'system' ? systemColorScheme : themeMode,
    isLoaded,
  };
}
