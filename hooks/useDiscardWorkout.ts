import { useCallback } from 'react';

import { useWorkoutCredentials } from '@/hooks/useWorkoutCredentials';
import { clearActiveSession, removePendingWorkoutOperationsForSession } from '@/utils/activeWorkoutStorage';
import { cancelWorkoutSessionOverHttp } from '@/utils/publicWorkoutSummaryFetch';
import { withTimeout } from '@/utils/withTimeout';

/** Deletes an unfinished workout from the server and this device. */
export function useDiscardWorkout() {
  const getCredentials = useWorkoutCredentials();

  return useCallback(
    async (sessionId: string) => {
      await withTimeout(
        cancelWorkoutSessionOverHttp({ sessionId, ...(await getCredentials()) }),
        12000,
        'Workout cancel timed out',
      );
      await removePendingWorkoutOperationsForSession(sessionId);
      await clearActiveSession();
    },
    [getCredentials],
  );
}
