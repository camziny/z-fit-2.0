import { useReplayWorkoutOperation } from '@/hooks/useReplayWorkoutOperation';
import { loadPendingWorkoutOperations, removePendingWorkoutOperation } from '@/utils/activeWorkoutStorage';
import { useConvexAuth } from 'convex/react';
import { usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

export default function WorkoutMutationSync() {
  const pathname = usePathname();
  const isWorkoutOpen = Boolean(pathname?.startsWith('/workout/'));
  const isWorkoutOpenRef = useRef(isWorkoutOpen);
  const replayOperation = useReplayWorkoutOperation();
  const { isLoading: isAuthLoading } = useConvexAuth();
  const [appStateStatus, setAppStateStatus] = useState<AppStateStatus>(AppState.currentState);
  const isSyncingRef = useRef(false);

  useEffect(() => {
    isWorkoutOpenRef.current = isWorkoutOpen;
  }, [isWorkoutOpen]);

  const syncPendingOperations = useCallback(async () => {
    if (isSyncingRef.current || appStateStatus !== 'active' || isAuthLoading) return;
    isSyncingRef.current = true;
    // A workout from another account is rejected until its owner signs in. It must not hold up the rest.
    const blockedSessionIds = new Set<string>();
    try {
      for (const operation of await loadPendingWorkoutOperations()) {
        // The workout screen sends its own operations while it is open.
        if (isWorkoutOpenRef.current) return;
        if (blockedSessionIds.has(operation.sessionId)) continue;
        try {
          await replayOperation(operation);
        } catch {
          blockedSessionIds.add(operation.sessionId);
          continue;
        }
        await removePendingWorkoutOperation(operation.id);
      }
    } finally {
      isSyncingRef.current = false;
    }
  }, [appStateStatus, isAuthLoading, replayOperation]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppStateStatus);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (isWorkoutOpen) return;
    syncPendingOperations().catch(() => {});
    const intervalId = setInterval(() => {
      syncPendingOperations().catch(() => {});
    }, 5000);
    return () => clearInterval(intervalId);
  }, [isWorkoutOpen, syncPendingOperations]);

  return null;
}
