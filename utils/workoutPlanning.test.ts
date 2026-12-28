import { describe, expect, it } from 'vitest';

import {
  buildPlannedWeightsInKg,
  capLightIsolationWeight,
  convertEstimate,
  estimateOneRepMax,
  estimateWeightForReps,
  getDisplayIncrement,
  getReferenceStrengthMultiplier,
  isLightIsolationExercise,
  isMinimalLoadExercise,
  oneRepMaxFromHistory,
  roundGymDisplayWeight,
} from './workoutPlanning';
import { convertWeight } from './weights';

describe('Epley load estimates', () => {
  it('estimates 1RM from a working set', () => {
    expect(estimateOneRepMax(225, 10)).toBe(300);
  });

  it('estimates target weight from 1RM and target reps', () => {
    expect(estimateWeightForReps(300, 10)).toBe(225);
    expect(Math.round(estimateWeightForReps(300, 5))).toBe(257);
  });
});

describe('getDisplayIncrement', () => {
  it('uses 5 lb / 2.5 kg for single loading', () => {
    expect(getDisplayIncrement('lbs', { loadingMode: 'single' })).toBe(5);
    expect(getDisplayIncrement('kg', { loadingMode: 'single' })).toBe(2.5);
  });

  it('uses pair-aware total increments', () => {
    expect(getDisplayIncrement('lbs', { loadingMode: 'pair' })).toBe(10);
    expect(getDisplayIncrement('kg', { loadingMode: 'pair' })).toBe(5);
  });
});

describe('roundGymDisplayWeight', () => {
  it('rounds by pair increment in lbs', () => {
    expect(roundGymDisplayWeight(62, 'lbs', { loadingMode: 'pair' })).toBe(60);
    expect(roundGymDisplayWeight(66, 'lbs', { loadingMode: 'pair' })).toBe(70);
  });

  it('rounds by single increment in kg', () => {
    expect(roundGymDisplayWeight(82.2, 'kg', { loadingMode: 'single' })).toBe(82.5);
    expect(roundGymDisplayWeight(81.1, 'kg', { loadingMode: 'single' })).toBe(80);
  });
});

describe('getReferenceStrengthMultiplier', () => {
  const snatchGripDeadlift = {
    _id: 'snatch',
    name: 'Snatch Grip Deadlift',
    equipment: 'barbell' as const,
    loadingMode: 'bar' as const,
  };

  it('keeps dumbbell gorilla row conservative from snatch grip deadlift', () => {
    const gorillaRow = {
      _id: 'gorilla-row',
      name: 'Dumbbell Gorilla Row',
      equipment: 'dumbbell' as const,
      loadingMode: 'single' as const,
    };
    const multiplier = getReferenceStrengthMultiplier(snatchGripDeadlift, gorillaRow);
    const suggestedWeight = roundGymDisplayWeight(
      estimateWeightForReps(300 * multiplier, 12),
      'lbs',
      gorillaRow,
    );

    expect(multiplier).toBe(0.35);
    expect(suggestedWeight).toBe(75);
  });

  it('keeps barbell curl conservative from snatch grip deadlift', () => {
    const barbellCurl = {
      _id: 'barbell-curl',
      name: 'Barbell Curl',
      equipment: 'barbell' as const,
      loadingMode: 'bar' as const,
    };
    const multiplier = getReferenceStrengthMultiplier(snatchGripDeadlift, barbellCurl);
    const suggestedWeight = roundGymDisplayWeight(
      estimateWeightForReps(300 * multiplier, 8),
      'lbs',
      barbellCurl,
    );

    expect(multiplier).toBe(0.25);
    expect(suggestedWeight).toBe(60);
  });

  it('keeps side lateral raises below generic dumbbell scaling from bench', () => {
    const benchPress = {
      _id: 'bench-press',
      name: 'Barbell Bench Press',
      equipment: 'barbell' as const,
      loadingMode: 'bar' as const,
    };
    const sideLateralRaise = {
      _id: 'side-lateral-raise',
      name: '1.5 Side Lateral Raise',
      equipment: 'dumbbell' as const,
      loadingMode: 'pair' as const,
    };
    const multiplier = getReferenceStrengthMultiplier(benchPress, sideLateralRaise);
    const suggestedWeight = roundGymDisplayWeight(
      estimateWeightForReps(300 * multiplier, 15),
      'lbs',
      sideLateralRaise,
    );

    expect(multiplier).toBe(0.3);
    expect(suggestedWeight).toBe(60);
  });

  it('uses trap bar deadlift as a deadlift reference for dumbbell accessories', () => {
    const trapBarDeadlift = {
      _id: 'trap-bar-deadlift',
      name: 'Trap Bar Deadlift',
      equipment: 'barbell' as const,
      loadingMode: 'bar' as const,
    };
    const reverseLunge = {
      _id: 'reverse-lunge',
      name: 'Dumbbell Reverse Lunge',
      equipment: 'dumbbell' as const,
      loadingMode: 'pair' as const,
    };

    expect(getReferenceStrengthMultiplier(trapBarDeadlift, reverseLunge)).toBe(0.3);
  });

  it('prescribes reverse hyper at bodyweight regardless of squat reference', () => {
    const backSquat = {
      _id: 'back-squat',
      name: 'Back Squat',
      equipment: 'barbell' as const,
      loadingMode: 'bar' as const,
    };
    const reverseHyper = {
      _id: 'reverse-hyper',
      name: 'Reverse Hyper',
      equipment: 'machine' as const,
      loadingMode: 'bar' as const,
    };

    expect(isMinimalLoadExercise(reverseHyper)).toBe(true);
    expect(getReferenceStrengthMultiplier(backSquat, reverseHyper)).toBe(0);
    expect(
      roundGymDisplayWeight(
        estimateWeightForReps(300 * getReferenceStrengthMultiplier(backSquat, reverseHyper), 15),
        'lbs',
        reverseHyper,
      ),
    ).toBe(0);
  });
});

describe('light isolation exercises', () => {
  const rotatorCuff = {
    _id: 'rotator-cuff',
    name: 'Rotator Cuff External Rotation',
    equipment: 'cable' as const,
    loadingMode: 'single' as const,
  };

  it('identifies rotator cuff external rotation as light isolation', () => {
    expect(isLightIsolationExercise(rotatorCuff)).toBe(true);
  });

  it('caps rotator cuff weights at 20 lbs', () => {
    expect(capLightIsolationWeight(45, 'lbs', rotatorCuff)).toBe(20);
    expect(capLightIsolationWeight([15, 25, 30], 'lbs', rotatorCuff)).toEqual([15, 20, 20]);
  });

  it('caps rotator cuff weights at 9 kg', () => {
    expect(capLightIsolationWeight(20, 'kg', rotatorCuff)).toBe(9);
  });
});

describe('buildPlannedWeightsInKg', () => {
  it('builds payload with exercise-specific rounding before kg conversion', () => {
    const plannedWeights = {
      exPair: 67,
      exSingle: 137,
    };
    const exercises = [
      { _id: 'exPair', loadingMode: 'pair' as const },
      { _id: 'exSingle', loadingMode: 'single' as const },
    ];

    const result = buildPlannedWeightsInKg(plannedWeights, 'lbs', exercises, convertWeight);

    expect(result.exPair).toBe(convertWeight(70, 'lbs', 'kg'));
    expect(result.exSingle).toBe(convertWeight(135, 'lbs', 'kg'));
  });

  it('preserves per-set planned weights when converting to kg', () => {
    const plannedWeights = {
      exBar: [168, 182, 193],
    };
    const exercises = [
      { _id: 'exBar', loadingMode: 'bar' as const },
    ];

    const result = buildPlannedWeightsInKg(plannedWeights, 'lbs', exercises, convertWeight);

    expect(result.exBar).toEqual([
      convertWeight(170, 'lbs', 'kg'),
      convertWeight(180, 'lbs', 'kg'),
      convertWeight(195, 'lbs', 'kg'),
    ]);
  });
});


describe('convertEstimate', () => {
  it('lowers a 1RM to a working weight and back', () => {
    expect(convertEstimate(200, '1rm', 'working')).toBeCloseTo(150);
    expect(convertEstimate(150, 'working', '1rm')).toBeCloseTo(200);
  });
});

describe('oneRepMaxFromHistory', () => {
  const inKg = (value: number) => value;

  it('uses the reps saved with a rating when the workout itself is too old to load', () => {
    const progression = { nextPlannedWeightKg: 95, lastCompletedReps: 5, lastUpdatedAt: 2 };
    const oneRepMax = oneRepMaxFromHistory({ progression }, inKg)!;
    expect(estimateWeightForReps(oneRepMax, 5)).toBeCloseTo(95);
  });

  it('falls back to the last estimate instead of guessing the reps of an older rating', () => {
    const progression = { nextPlannedWeightKg: 95, lastUpdatedAt: 2 };
    const assessment = { value: 100, unit: 'kg', type: '1rm', createdAt: 1 } as const;
    expect(oneRepMaxFromHistory({ progression }, inKg)).toBeUndefined();
    expect(oneRepMaxFromHistory({ progression, assessment }, inKg)).toBe(100);
  });
  const assessment = { value: 100, unit: 'kg', type: '1rm', createdAt: 10 } as const;
  const completedSet = { weightKg: 90, reps: 5, completedAt: 20 };

  it('has no answer without history', () => {
    expect(oneRepMaxFromHistory({}, inKg)).toBeUndefined();
  });

  it('prefers whichever of the estimate and the last workout is newer', () => {
    expect(oneRepMaxFromHistory({ assessment, completedSet }, inKg)).toBeCloseTo(105);
    expect(oneRepMaxFromHistory({ assessment: { ...assessment, createdAt: 30 }, completedSet }, inKg)).toBe(100);
  });

  it('repeats the same weight at the same reps instead of creeping upwards', () => {
    const oneRepMax = oneRepMaxFromHistory({ completedSet }, inKg)!;
    expect(estimateWeightForReps(oneRepMax, 5)).toBeCloseTo(90);
  });

  it('uses the progressed weight once the workout has an effort rating', () => {
    const progression = { lastCompletedWeightKg: 90, nextPlannedWeightKg: 95, lastUpdatedAt: 21 };
    const oneRepMax = oneRepMaxFromHistory({ assessment, completedSet, progression }, inKg)!;
    expect(estimateWeightForReps(oneRepMax, 5)).toBeCloseTo(95);
  });

  it('ignores an effort rating from before the last workout', () => {
    const progression = { lastCompletedWeightKg: 80, nextPlannedWeightKg: 85, lastUpdatedAt: 15 };
    const oneRepMax = oneRepMaxFromHistory({ completedSet, progression }, inKg)!;
    expect(estimateWeightForReps(oneRepMax, 5)).toBeCloseTo(90);
  });
});
