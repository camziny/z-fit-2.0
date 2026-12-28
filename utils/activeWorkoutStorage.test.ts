import { beforeEach, describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
  },
}));

import {
  appendPendingWorkoutOperation,
  applyWorkoutOperations,
  loadPendingWorkoutOperations,
  removePendingWorkoutOperation,
  type WorkoutOperation,
} from './activeWorkoutStorage';

const target = { sessionId: 's1', exerciseIndex: 0, setIndex: 0, createdAt: 1 };
const session = { _id: 's1', exercises: [{ sets: [{ reps: 8, weight: 60, done: false }] }] };
const firstSet = (operations: WorkoutOperation[]) =>
  applyWorkoutOperations(session, operations).exercises[0].sets[0];

describe('correcting a set', () => {
  it('keeps edited reps when the set is then marked done', () => {
    const set = firstSet([
      { ...target, id: '1', type: 'updateSetReps', reps: 6 },
      { ...target, id: '2', type: 'markSetDone', weight: 60 },
    ]);
    expect(set).toMatchObject({ reps: 8, completedReps: 6, completedWeight: 60, done: true });
  });

  it('undoes a finished set and lets it be finished again at another weight', () => {
    const mark = { ...target, id: '1', type: 'markSetDone', weight: 60 } as const;
    const undo = { ...target, id: '2', type: 'undoSet' } as const;
    expect(firstSet([mark, undo])).toMatchObject({ done: false, completedWeight: undefined });
    expect(firstSet([mark, undo, { ...mark, id: '3', weight: 55 }])).toMatchObject({ done: true, completedWeight: 55 });
  });
});

describe('effort ratings', () => {
  const rated = { _id: 's1', exercises: [{ rir: 3, sets: [{ reps: 8, weight: 60, done: true }, { reps: 8, weight: 60, done: false }] }] };
  const ratingAfter = (operation: WorkoutOperation) => applyWorkoutOperations(rated, [operation]).exercises[0].rir;

  it('asks again after the finished sets change', () => {
    expect(ratingAfter({ ...target, id: '1', type: 'markSetDone', setIndex: 1 })).toBeUndefined();
    expect(ratingAfter({ ...target, id: '1', type: 'undoSet' })).toBeUndefined();
    expect(ratingAfter({ ...target, id: '1', type: 'updateSetReps', reps: 6 })).toBeUndefined();
  });

  it('keeps the rating when they stay the same', () => {
    expect(ratingAfter({ ...target, id: '1', type: 'markSetDone' })).toBe(3);
    expect(ratingAfter({ ...target, id: '1', type: 'updateSetReps', setIndex: 1, reps: 6 })).toBe(3);
  });
});

describe('pending operations', () => {
  beforeEach(() => storage.clear());

  it('keeps an operation added while another is being removed', async () => {
    const operation = (id: string) => ({ ...target, id, type: 'undoSet' }) as const;
    await appendPendingWorkoutOperation(operation('a'));
    await Promise.all([removePendingWorkoutOperation('a'), appendPendingWorkoutOperation(operation('b'))]);
    expect((await loadPendingWorkoutOperations()).map(({ id }) => id)).toEqual(['b']);
  });
});
