import { useMutation } from 'convex/react';
import { useCallback } from 'react';

import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';
import type { WorkoutOperation } from '@/utils/activeWorkoutStorage';

/** Sends one queued workout operation to the server. */
export function useReplayWorkoutOperation() {
  const markSetDone = useMutation(api.sessions.markSetDone);
  const undoSet = useMutation(api.sessions.undoSet);
  const updateSetReps = useMutation(api.sessions.updateSetReps);
  const updatePlannedWeight = useMutation(api.sessions.updatePlannedWeight);
  const recordExerciseRIR = useMutation(api.sessions.recordExerciseRIR);
  const completeSession = useMutation(api.sessions.completeSession);

  return useCallback(
    async (operation: WorkoutOperation) => {
      const sessionId = operation.sessionId as Id<'sessions'>;
      switch (operation.type) {
        case 'markSetDone': {
          const { exerciseIndex, setIndex, reps, weight } = operation;
          return await markSetDone({ sessionId, exerciseIndex, setIndex, reps, weight });
        }
        case 'undoSet': {
          const { exerciseIndex, setIndex } = operation;
          return await undoSet({ sessionId, exerciseIndex, setIndex });
        }
        case 'updateSetReps': {
          const { exerciseIndex, setIndex, reps } = operation;
          return await updateSetReps({ sessionId, exerciseIndex, setIndex, reps });
        }
        case 'updatePlannedWeight': {
          const { exerciseIndex, fromSetIndex, weightKg } = operation;
          return await updatePlannedWeight({ sessionId, exerciseIndex, fromSetIndex, weightKg });
        }
        case 'recordExerciseRIR': {
          const { exerciseIndex, rir } = operation;
          return await recordExerciseRIR({ sessionId, exerciseIndex, rir });
        }
        case 'completeSession':
          return await completeSession({ sessionId });
      }
    },
    [completeSession, markSetDone, recordExerciseRIR, undoSet, updatePlannedWeight, updateSetReps],
  );
}
