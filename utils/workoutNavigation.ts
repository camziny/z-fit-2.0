export type SetPosition = { exerciseIndex: number; setIndex: number };

type NavigableExercise = {
  groupId?: string;
  groupOrder?: number;
  sets: { done?: boolean }[];
};

/** -1 when every set is done. */
export const firstUnfinishedSetIndex = (exercise: NavigableExercise) => exercise.sets.findIndex((set) => !set.done);

/** The exercises in the same superset, in order. Just the exercise itself when it is not in one. */
export function supersetMemberIndexes(exercises: NavigableExercise[], exerciseIndex: number): number[] {
  const { groupId } = exercises[exerciseIndex];
  if (!groupId) return [exerciseIndex];
  return exercises
    .map((exercise, index) => ({ exercise, index }))
    .filter(({ exercise }) => exercise.groupId === groupId)
    .sort((a, b) => (a.exercise.groupOrder ?? 0) - (b.exercise.groupOrder ?? 0) || a.index - b.index)
    .map(({ index }) => index);
}

function firstUnfinishedIn(exercises: NavigableExercise[], exerciseIndexes: number[]): SetPosition | null {
  for (const exerciseIndex of exerciseIndexes) {
    const setIndex = firstUnfinishedSetIndex(exercises[exerciseIndex]);
    if (setIndex !== -1) return { exerciseIndex, setIndex };
  }
  return null;
}

/** Every item after `start`, wrapping round so that `start` itself comes last. */
function rotateAfter(items: number[], start: number): number[] {
  const position = items.indexOf(start);
  return [...items.slice(position + 1), ...items.slice(0, position + 1)];
}

function firstUnfinishedAfter(exercises: NavigableExercise[], exerciseIndex: number): SetPosition | null {
  return firstUnfinishedIn(exercises, rotateAfter(exercises.map((_, index) => index), exerciseIndex));
}

/** Where to open a workout. Null when every set is done. */
export function findResumePosition(exercises: NavigableExercise[]): SetPosition | null {
  const first = firstUnfinishedIn(exercises, exercises.map((_, index) => index));
  if (!first) return null;
  // Superset members alternate, so the next one is whichever has the earliest unfinished set.
  return supersetMemberIndexes(exercises, first.exerciseIndex)
    .map((exerciseIndex) => ({ exerciseIndex, setIndex: firstUnfinishedSetIndex(exercises[exerciseIndex]) }))
    .filter(({ setIndex }) => setIndex !== -1)
    .reduce((earliest, candidate) => (candidate.setIndex < earliest.setIndex ? candidate : earliest));
}

/** Where to go after finishing the set at `from`. Wraps back to skipped sets. Null when every set is done. */
export function findNextUnfinishedSet(exercises: NavigableExercise[], from: SetPosition): SetPosition | null {
  const current = exercises[from.exerciseIndex];
  if (current.groupId) {
    const members = rotateAfter(supersetMemberIndexes(exercises, from.exerciseIndex), from.exerciseIndex);
    const nextInSuperset = firstUnfinishedIn(exercises, members);
    if (nextInSuperset) return nextInSuperset;
  }
  const laterSetIndex = current.sets.findIndex((set, index) => index > from.setIndex && !set.done);
  if (laterSetIndex !== -1) return { exerciseIndex: from.exerciseIndex, setIndex: laterSetIndex };
  return firstUnfinishedAfter(exercises, from.exerciseIndex);
}

/** Where the Next button goes: the following set, then other exercises with unfinished sets. */
export function findNextPosition(exercises: NavigableExercise[], from: SetPosition): SetPosition | null {
  if (from.setIndex + 1 < exercises[from.exerciseIndex].sets.length) {
    return { exerciseIndex: from.exerciseIndex, setIndex: from.setIndex + 1 };
  }
  const next = firstUnfinishedAfter(exercises, from.exerciseIndex);
  const isSamePosition = next?.exerciseIndex === from.exerciseIndex && next.setIndex === from.setIndex;
  return isSamePosition ? null : next;
}
