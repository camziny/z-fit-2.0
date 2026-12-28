import { describe, expect, it } from 'vitest';

import { findNextPosition, findNextUnfinishedSet, findResumePosition } from './workoutNavigation';

const exercise = (done: string, groupId?: string, groupOrder?: number) => ({
  groupId,
  groupOrder,
  sets: [...done].map((mark) => ({ done: mark === 'x' })),
});
const at = (exerciseIndex: number, setIndex: number) => ({ exerciseIndex, setIndex });

describe('findResumePosition', () => {
  it('opens on the first unfinished set', () => {
    expect(findResumePosition([exercise('xxx'), exercise('x..')])).toEqual(at(1, 1));
  });

  it('keeps alternating inside a superset', () => {
    expect(findResumePosition([exercise('x..', 'a', 1), exercise('...', 'a', 2)])).toEqual(at(1, 0));
    expect(findResumePosition([exercise('x..', 'a', 1), exercise('x..', 'a', 2)])).toEqual(at(0, 1));
  });

  it('returns null when every set is done', () => {
    expect(findResumePosition([exercise('xx')])).toBeNull();
  });
});

describe('findNextUnfinishedSet', () => {
  it('moves through sets, then exercises', () => {
    expect(findNextUnfinishedSet([exercise('x.'), exercise('..')], at(0, 0))).toEqual(at(0, 1));
    expect(findNextUnfinishedSet([exercise('xx'), exercise('..')], at(0, 1))).toEqual(at(1, 0));
  });

  it('skips finished exercises', () => {
    expect(findNextUnfinishedSet([exercise('x'), exercise('x'), exercise('.')], at(0, 0))).toEqual(at(2, 0));
  });

  it('returns to skipped sets after the last exercise', () => {
    expect(findNextUnfinishedSet([exercise('x.x'), exercise('xx')], at(1, 1))).toEqual(at(0, 1));
    expect(findNextUnfinishedSet([exercise('xx'), exercise('.x')], at(1, 1))).toEqual(at(1, 0));
  });

  it('alternates superset exercises before moving on', () => {
    const superset = [exercise('x.', 'a', 1), exercise('..', 'a', 2), exercise('.')];
    expect(findNextUnfinishedSet(superset, at(0, 0))).toEqual(at(1, 0));
    const finished = [exercise('xx', 'a', 1), exercise('xx', 'a', 2), exercise('.')];
    expect(findNextUnfinishedSet(finished, at(1, 1))).toEqual(at(2, 0));
  });

  it('returns null when every set is done', () => {
    expect(findNextUnfinishedSet([exercise('x'), exercise('x')], at(1, 0))).toBeNull();
  });
});

describe('findNextPosition', () => {
  it('steps through finished sets in the same exercise so they can be corrected', () => {
    expect(findNextPosition([exercise('xx')], at(0, 0))).toEqual(at(0, 1));
  });

  it('wraps to a skipped set from the end of the workout', () => {
    expect(findNextPosition([exercise('.x'), exercise('..')], at(1, 1))).toEqual(at(0, 0));
  });

  it('has nowhere to go from the only unfinished set', () => {
    expect(findNextPosition([exercise('x'), exercise('x.')], at(1, 1))).toBeNull();
  });
});
