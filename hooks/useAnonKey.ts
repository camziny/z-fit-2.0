import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

const ANON_KEY_STORAGE = 'z-fit-anon-key';

async function loadOrCreateAnonKey() {
  const existing = await AsyncStorage.getItem(ANON_KEY_STORAGE);
  if (existing) return existing;
  const generated = `anon-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  await AsyncStorage.setItem(ANON_KEY_STORAGE, generated);
  return generated;
}

let anonKeyPromise: Promise<string> | null = null;

// Shared, so that two screens loading at once can't each create a guest identity.
function getAnonKey() {
  anonKeyPromise ??= loadOrCreateAnonKey().catch((error) => {
    anonKeyPromise = null;
    throw error;
  });
  return anonKeyPromise;
}

export function useAnonKey() {
  const [anonKey, setAnonKey] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    getAnonKey()
      .then(setAnonKey)
      .catch(() => {})
      .finally(() => setIsLoaded(true));
  }, []);

  return { anonKey, isLoaded } as const;
}
