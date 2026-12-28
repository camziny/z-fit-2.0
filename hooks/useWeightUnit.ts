import { useCallback } from 'react';

import { usePreferences } from '@/components/PreferencesProvider';
import type { WeightUnit } from '@/utils/weights';
import { convertWeight, formatWeight as coreFormat } from '@/utils/weights';

export function useWeightUnit() {
  const { preferences, setPreference } = usePreferences();
  const { weightUnit } = preferences;

  const setWeightUnit = useCallback((unit: WeightUnit) => setPreference('weightUnit', unit), [setPreference]);
  const formatWeight = useCallback((weight: number) => coreFormat(weight, weightUnit), [weightUnit]);

  return { weightUnit, setWeightUnit, convertWeight, formatWeight };
}
