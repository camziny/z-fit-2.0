import AsyncStorage from '@react-native-async-storage/async-storage';

const ACTIVE_SESSION_ID_KEY = 'z-fit-active-session-id';
const ACTIVE_SESSION_KEY = 'z-fit-active-session';
const PENDING_OPS_KEY = 'z-fit-workout-mutation-queue';

export type WorkoutOperation =
  | {
      id: string;
      type: 'markSetDone';
      sessionId: string;
      exerciseIndex: number;
      setIndex: number;
      reps?: number;
      weight?: number;
      createdAt: number;
    }
  | {
      id: string;
      type: 'undoSet';
      sessionId: string;
      exerciseIndex: number;
      setIndex: number;
      createdAt: number;
    }
  | {
      id: string;
      type: 'updateSetReps';
      sessionId: string;
      exerciseIndex: number;
      setIndex: number;
      reps: number;
      createdAt: number;
    }
  | {
      id: string;
      type: 'updatePlannedWeight';
      sessionId: string;
      exerciseIndex: number;
      fromSetIndex?: number;
      weightKg: number;
      createdAt: number;
    }
  | {
      id: string;
      type: 'recordExerciseRIR';
      sessionId: string;
      exerciseIndex: number;
      rir: number;
      createdAt: number;
    }
  | {
      id: string;
      type: 'completeSession';
      sessionId: string;
      createdAt: number;
    };

type WithoutEnvelope<T> = T extends WorkoutOperation ? Omit<T, 'id' | 'sessionId' | 'createdAt'> : never;
export type WorkoutOperationInput = WithoutEnvelope<WorkoutOperation>;

export async function saveActiveSession(session: any) {
  await AsyncStorage.multiSet([
    [ACTIVE_SESSION_ID_KEY, String(session._id)],
    [ACTIVE_SESSION_KEY, JSON.stringify(session)],
  ]);
}

export function loadActiveSessionId() {
  return AsyncStorage.getItem(ACTIVE_SESSION_ID_KEY);
}

export async function loadActiveSession() {
  const raw = await AsyncStorage.getItem(ACTIVE_SESSION_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function clearActiveSession() {
  await AsyncStorage.multiRemove([ACTIVE_SESSION_ID_KEY, ACTIVE_SESSION_KEY]);
}

export async function loadPendingWorkoutOperations() {
  const raw = await AsyncStorage.getItem(PENDING_OPS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed as WorkoutOperation[] : [];
  } catch {
    return [];
  }
}

let pendingOperationsWriteQueue: Promise<void> = Promise.resolve();

// The workout screen and the background sync both write this list, so every change
// re-reads it in turn. Saving a stale copy would drop the other writer's operations.
function updatePendingWorkoutOperations(update: (operations: WorkoutOperation[]) => WorkoutOperation[]) {
  const write = pendingOperationsWriteQueue.then(async () => {
    const operations = await loadPendingWorkoutOperations();
    await AsyncStorage.setItem(PENDING_OPS_KEY, JSON.stringify(update(operations)));
  });
  pendingOperationsWriteQueue = write.catch(() => {});
  return write;
}

export function appendPendingWorkoutOperation(operation: WorkoutOperation) {
  return updatePendingWorkoutOperations((operations) => [...operations, operation]);
}

export function removePendingWorkoutOperation(operationId: string) {
  return updatePendingWorkoutOperations((operations) =>
    operations.filter((operation) => operation.id !== operationId),
  );
}

export function removePendingWorkoutOperationsForSession(sessionId: string) {
  return updatePendingWorkoutOperations((operations) =>
    operations.filter((operation) => String(operation.sessionId) !== String(sessionId)),
  );
}

export function createWorkoutOperation(sessionId: string, input: WorkoutOperationInput) {
  const createdAt = Date.now();
  const id = `${input.type}:${createdAt}:${Math.random().toString(36).slice(2)}`;
  return { ...input, id, sessionId, createdAt } as WorkoutOperation;
}

function updateSet(
  session: any,
  { exerciseIndex, setIndex }: { exerciseIndex: number; setIndex: number },
  update: (set: any) => any,
) {
  return {
    ...session,
    exercises: session.exercises.map((exercise: any, index: number) => {
      if (index !== exerciseIndex) return exercise;
      const before = exercise.sets[setIndex];
      const after = update(before);
      // An effort rating describes the sets done so far, so changing them means asking again.
      const isRatingStale = after !== before && (before.done || after.done);
      return {
        ...exercise,
        rir: isRatingStale ? undefined : exercise.rir,
        sets: exercise.sets.map((set: any, i: number) => (i === setIndex ? after : set)),
      };
    }),
  };
}

export function applyWorkoutOperation(session: any, operation: WorkoutOperation) {
  if (!session || String(session._id) !== String(operation.sessionId)) return session;
  if (operation.type === 'markSetDone') {
    return updateSet(session, operation, (set) =>
      set.done
        ? set
        : {
            ...set,
            done: true,
            completedAt: operation.createdAt,
            completedReps: operation.reps ?? set.completedReps,
            completedWeight: operation.weight ?? set.completedWeight,
          },
    );
  }
  if (operation.type === 'undoSet') {
    return updateSet(session, operation, (set) => ({
      ...set,
      done: false,
      completedAt: undefined,
      completedWeight: undefined,
    }));
  }
  if (operation.type === 'updateSetReps') {
    return updateSet(session, operation, (set) => ({ ...set, completedReps: operation.reps }));
  }
  if (operation.type === 'updatePlannedWeight') {
    return {
      ...session,
      exercises: session.exercises.map((exercise: any, exerciseIndex: number) => {
        if (exerciseIndex !== operation.exerciseIndex) return exercise;
        const start = operation.fromSetIndex ?? 0;
        return {
          ...exercise,
          sets: exercise.sets.map((set: any, setIndex: number) => {
            if (setIndex < start || set.done) return set;
            return { ...set, weight: operation.weightKg };
          }),
        };
      }),
    };
  }
  if (operation.type === 'recordExerciseRIR') {
    return {
      ...session,
      exercises: session.exercises.map((exercise: any, exerciseIndex: number) =>
        exerciseIndex === operation.exerciseIndex ? { ...exercise, rir: operation.rir } : exercise
      ),
    };
  }
  if (operation.type === 'completeSession') {
    return {
      ...session,
      status: 'completed',
      completedAt: session.completedAt ?? operation.createdAt,
    };
  }
  return session;
}

export function applyWorkoutOperations(session: any, operations: WorkoutOperation[]) {
  return operations.reduce((current, operation) => applyWorkoutOperation(current, operation), session);
}
