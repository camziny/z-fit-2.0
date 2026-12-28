import { useAuth } from '@clerk/clerk-expo';
import { useCallback } from 'react';

import { useAnonKey } from '@/hooks/useAnonKey';
import { withTimeout } from '@/utils/withTimeout';

type WorkoutCredentials = { authToken?: string | null; anonKey?: string };

/** Identifies the owner of a workout in HTTP calls: an auth token when signed in, otherwise the guest key. */
export function useWorkoutCredentials() {
  const { isSignedIn, getToken } = useAuth();
  const { anonKey } = useAnonKey();

  return useCallback(async (): Promise<WorkoutCredentials> => {
    if (!isSignedIn) return { anonKey: anonKey ?? undefined };
    return { authToken: await withTimeout(getToken({ template: 'convex' }), 3000, 'Unable to get auth token') };
  }, [anonKey, getToken, isSignedIn]);
}
