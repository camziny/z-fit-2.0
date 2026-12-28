import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { getCurrentUser } from './lib/auth';
import { computeNextPlannedWeight, findLastCompletedSet } from '../utils/workoutProgression';
const RECENT_SESSION_LIMIT = 25;
const SETUP_RECENT_SESSION_LIMIT = 8;

// The account always comes from the sign-in token. A user ID sent by the client could be anyone's.
async function resolveUserId(ctx: any) {
  const identity = await ctx.auth.getUserIdentity?.();
  if (!identity?.subject) return undefined;
  const existing = await ctx.db
    .query('users')
    .withIndex('by_clerk_id', (q: any) => q.eq('clerkUserId', identity.subject))
    .first();
  if (existing) return existing._id;
  const now = Date.now();
  const newId = await ctx.db.insert('users', {
    clerkUserId: identity.subject,
    displayName: identity.name ?? undefined,
    createdAt: now,
  });
  return newId;
}

async function resolveExistingUserId(ctx: any) {
  const identity = await ctx.auth.getUserIdentity?.();
  if (!identity?.subject) return undefined;
  const existing = await ctx.db
    .query('users')
    .withIndex('by_clerk_id', (q: any) => q.eq('clerkUserId', identity.subject))
    .first();
  return existing?._id;
}

async function getLatestAssessment(ctx: any, exerciseId: any, userId?: any, anonKey?: string) {
  if (userId) {
    return await ctx.db
      .query('assessments')
      .withIndex('by_user_exercise_created', (q: any) => q.eq('userId', userId).eq('exerciseId', exerciseId))
      .order('desc')
      .first();
  }
  if (anonKey) {
    return await ctx.db
      .query('assessments')
      .withIndex('by_anon_exercise_created', (q: any) => q.eq('anonKey', anonKey).eq('exerciseId', exerciseId))
      .order('desc')
      .first();
  }
  return null;
}

async function getRecentSessions(ctx: any, userId?: any, anonKey?: string, limit = RECENT_SESSION_LIMIT) {
  const sessions: any[] = [];
  if (userId) {
    const userSessions = await ctx.db
      .query('sessions')
      .withIndex('by_user_started', (q: any) => q.eq('userId', userId))
      .order('desc')
      .take(limit);
    sessions.push(...userSessions);
  }
  if (anonKey) {
    const anonSessions = await ctx.db
      .query('sessions')
      .withIndex('by_anon_started', (q: any) => q.eq('anonKey', anonKey))
      .order('desc')
      .take(limit);
    sessions.push(...anonSessions);
  }
  return sessions.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

export const recordAssessment = mutation({
  args: {
    anonKey: v.optional(v.string()),
    exerciseId: v.id('exercises'),
    type: v.union(v.literal('1rm'), v.literal('working')),
    value: v.number(),
    unit: v.union(v.literal('kg'), v.literal('lbs')),
  },
  handler: async (ctx, { anonKey, exerciseId, type, value, unit }) => {
    const resolvedUserForAssessment = await resolveUserId(ctx);
    await ctx.db.insert('assessments', {
      userId: resolvedUserForAssessment,
      anonKey,
      exerciseId,
      type,
      value,
      unit,
      createdAt: Date.now(),
    });
    return true;
  },
});

export const getLatestAssessments = query({
  args: { anonKey: v.optional(v.string()), exerciseIds: v.array(v.id('exercises')) },
  handler: async (ctx, { anonKey, exerciseIds }) => {
    const result: Record<string, any> = {};
    const effectiveUserId = anonKey ? undefined : await resolveExistingUserId(ctx);
    for (const exId of exerciseIds) {
      const latest = await getLatestAssessment(ctx as any, exId, effectiveUserId, anonKey);
      if (latest) {
        result[exId] = latest;
      }
    }
    return result;
  },
});

/** Guest workouts have no account to check. Only the device that started one is ever given its ID. */
async function canAccessSession(ctx: QueryCtx, session: Doc<'sessions'>) {
  return session.userId === undefined || session.userId === (await resolveExistingUserId(ctx));
}

export const getSession = query({
  args: { sessionId: v.id('sessions') },
  handler: async (ctx, { sessionId }) => {
    const session = await ctx.db.get(sessionId);
    if (!session || !(await canAccessSession(ctx, session))) return null;
    // The guest key can claim a guest's workouts, so it never leaves the server.
    const { anonKey: _anonKey, ...visible } = session;
    return visible;
  },
});

export const getLatestActiveSession = query({
  args: { anonKey: v.optional(v.string()) },
  handler: async (ctx, { anonKey }) => {
    const effectiveUserId = anonKey ? undefined : await resolveExistingUserId(ctx);
    const sessions: any[] = [];
    if (effectiveUserId) {
      const userSession = await ctx.db
        .query('sessions')
        .withIndex('by_user_status_started', q => q.eq('userId', effectiveUserId).eq('status', 'active'))
        .order('desc')
        .first();
      if (userSession) sessions.push(userSession);
    }
    if (anonKey) {
      const anonSession = await ctx.db
        .query('sessions')
        .withIndex('by_anon_status_started', q => q.eq('anonKey', anonKey).eq('status', 'active'))
        .order('desc')
        .first();
      if (anonSession) sessions.push(anonSession);
    }
    const active = sessions.sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))[0];
    return active ?? null;
  },
});

export const startFromTemplate = mutation({
  args: { 
    templateId: v.id('templates'), 
    anonKey: v.optional(v.string()),
    plannedWeights: v.optional(v.record(v.string(), v.union(v.number(), v.array(v.number()))))
  },
  handler: async (ctx, { templateId, anonKey, plannedWeights = {} }) => {
    const resolvedUserId = await resolveUserId(ctx);
    const template = await ctx.db.get(templateId);
    if (!template) throw new Error('Template not found');
    const now = Date.now();
    const itemsWithNames = await Promise.all(
      template.items
        .sort((a: any, b: any) => a.order - b.order)
        .map(async (item: any) => {
          const ex = (await ctx.db.get(item.exerciseId)) as any;
          // Merge provided plannedWeights with progression profile next weights
          let plannedWeight = plannedWeights[item.exerciseId] as number | number[] | undefined;
          if (plannedWeight === undefined && resolvedUserId) {
            const prof = await ctx.db
              .query('progressionProfiles')
              .withIndex('by_user_exercise', (q: any) => q.eq('userId', resolvedUserId).eq('exerciseId', item.exerciseId))
              .first();
            if (prof?.nextPlannedWeightKg !== undefined) plannedWeight = prof.nextPlannedWeightKg;
          }
          return {
            exerciseId: item.exerciseId,
            exerciseName: (ex?.name as string) ?? '',
            equipment: ex?.equipment,
            loadingMode: ex?.loadingMode,
            loadBasis: (ex?.isWeighted === false ? 'bodyweight' : 'external') as 'external' | 'bodyweight',
            order: item.order,
            groupId: item.groupId,
            groupOrder: item.groupOrder,
            restSec: item.sets[0]?.restSec,
            rir: undefined,
            sets: item.sets.map((s: any, setIndex: number) => ({ 
              reps: s.reps, 
              weight: Array.isArray(plannedWeight) ? plannedWeight[setIndex] ?? s.weight : plannedWeight ?? s.weight, 
              done: false 
            })),
          };
        })
    );

    const session = {
      userId: resolvedUserId,
      anonKey,
      templateId,
      status: 'active' as const,
      startedAt: now,
      createdAt: now,
      exercises: itemsWithNames,
    };
    const sessionId = await ctx.db.insert('sessions', session);
    return { sessionId, session: { ...session, _id: sessionId } };
  },
});

// The app queues the mutations from here to completeSession and retries until they succeed.
// They ignore a deleted or finished session, because an error would block everything queued behind it.
async function loadEditableSession(ctx: MutationCtx, sessionId: Id<'sessions'>) {
  const session = await ctx.db.get(sessionId);
  if (!session) return null;
  if (!(await canAccessSession(ctx, session))) throw new Error('Unauthorized');
  return session.status === 'active' ? session : null;
}

export const markSetDone = mutation({
  args: { sessionId: v.id('sessions'), exerciseIndex: v.number(), setIndex: v.number(), reps: v.optional(v.number()), weight: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const s = await loadEditableSession(ctx, args.sessionId);
    if (!s) return true;
    const ex = s.exercises[args.exerciseIndex];
    if (!ex) throw new Error('Exercise not found');
    const st = ex.sets[args.setIndex];
    if (!st) throw new Error('Set not found');
    if (st.done) return true;
    st.done = true;
    st.completedAt = Date.now();
    if (args.reps !== undefined) st.completedReps = args.reps;
    if (args.weight !== undefined) st.completedWeight = args.weight;
    // An effort rating describes the sets done so far, so changing them means asking again.
    delete ex.rir;
    await ctx.db.patch(args.sessionId, { exercises: s.exercises });
    return true;
  },
});

async function loadSet(
  ctx: MutationCtx,
  { sessionId, exerciseIndex, setIndex }: { sessionId: Id<'sessions'>; exerciseIndex: number; setIndex: number }
) {
  const session = await loadEditableSession(ctx, sessionId);
  if (!session) return null;
  const exercise = session.exercises[exerciseIndex];
  const set = exercise?.sets[setIndex];
  if (!set) throw new Error('Set not found');
  return { session, exercise, set };
}

export const undoSet = mutation({
  args: { sessionId: v.id('sessions'), exerciseIndex: v.number(), setIndex: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const loaded = await loadSet(ctx, args);
    if (!loaded) return null;
    const { session, exercise, set } = loaded;
    if (set.done) delete exercise.rir;
    set.done = false;
    delete set.completedAt;
    delete set.completedWeight;
    await ctx.db.patch(session._id, { exercises: session.exercises });
    return null;
  },
});

export const updateSetReps = mutation({
  args: { sessionId: v.id('sessions'), exerciseIndex: v.number(), setIndex: v.number(), reps: v.number() },
  returns: v.null(),
  handler: async (ctx, { reps, ...target }) => {
    if (!Number.isInteger(reps) || reps < 1) throw new Error('Reps must be a positive whole number');
    const loaded = await loadSet(ctx, target);
    if (!loaded) return null;
    const { session, exercise, set } = loaded;
    if (set.done) delete exercise.rir;
    set.completedReps = reps;
    await ctx.db.patch(session._id, { exercises: session.exercises });
    return null;
  },
});

export const updatePlannedWeight = mutation({
  args: {
    sessionId: v.id('sessions'),
    exerciseIndex: v.number(),
    fromSetIndex: v.optional(v.number()),
    weightKg: v.number(),
  },
  handler: async (ctx, { sessionId, exerciseIndex, fromSetIndex, weightKg }) => {
    const s = await loadEditableSession(ctx, sessionId);
    if (!s) return true;
    const ex = s.exercises[exerciseIndex];
    if (!ex) throw new Error('Exercise not found');
    const start = fromSetIndex ?? 0;
    for (let i = start; i < ex.sets.length; i++) {
      const st = ex.sets[i];
      if (st.done) continue;
      st.weight = weightKg;
    }
    await ctx.db.patch(sessionId, { exercises: s.exercises });
    return true;
  },
});

export const recordExerciseRIR = mutation({
  args: { sessionId: v.id('sessions'), exerciseIndex: v.number(), rir: v.number() },
  handler: async (ctx, { sessionId, exerciseIndex, rir }) => {
    const s = await loadEditableSession(ctx, sessionId);
    if (!s) return true;
    const ex = s.exercises[exerciseIndex];
    if (!ex) throw new Error('Exercise not found');
    ex.rir = rir;

    const lastSet = findLastCompletedSet(ex.sets);

    // Ensure session has userId if available via identity
    if (!s.userId) {
      const newUserId = await resolveUserId(ctx);
      if (newUserId) s.userId = newUserId as any;
    }
    await ctx.db.patch(sessionId, {
      userId: s.userId,
      exercises: s.exercises,
    });

    // Update progression profile
    const resolvedUserId = s.userId;
    if (lastSet && resolvedUserId) {
      // Upsert by userId/exerciseId (avoid cross-user pooling)
      const profileQuery = ctx.db
        .query('progressionProfiles')
        .withIndex('by_user_exercise', q => q.eq('userId', resolvedUserId).eq('exerciseId', ex.exerciseId));
      const existing = await profileQuery.first();
      const now = Date.now();
      const exerciseMeta = (await ctx.db.get(ex.exerciseId)) as any;
      const nextPlannedWeightKg = computeNextPlannedWeight(lastSet.weightKg, rir, {
        loadingMode: exerciseMeta?.loadingMode ?? ex.loadingMode,
        roundingIncrementKg: exerciseMeta?.roundingIncrementKg,
      });
      if (existing) {
        await ctx.db.patch(existing._id, {
          lastCompletedWeightKg: lastSet.weightKg,
          lastCompletedReps: lastSet.reps,
          lastRIR: rir,
          nextPlannedWeightKg,
          lastUpdatedAt: now,
        });
      } else {
        await ctx.db.insert('progressionProfiles', {
          userId: resolvedUserId,
          exerciseId: ex.exerciseId,
          categoryKey: undefined,
          lastCompletedWeightKg: lastSet.weightKg,
          lastCompletedReps: lastSet.reps,
          lastRIR: rir,
          nextPlannedWeightKg,
          lastUpdatedAt: now,
        });
      }
    }

    return true;
  },
});

export const completeSession = mutation({
  args: { sessionId: v.id('sessions') },
  returns: v.boolean(),
  handler: async (ctx, { sessionId }) => {
    const s = await loadEditableSession(ctx, sessionId);
    if (!s) return true;
    const hasDoneSet = s.exercises.some((ex) => ex.sets.some((set) => set.done));
    if (!hasDoneSet) throw new Error('Cannot complete a workout with no finished sets');
    const completedAt = Date.now();
    await ctx.db.patch(sessionId, {
      status: 'completed',
      completedAt,
    });

    if (s.userId) {
      await ctx.scheduler.runAfter(0, internal.notifications.notifyGroupWorkout, {
        userId: s.userId,
        sessionId,
      });
    }

    return true;
  },
});

export const cancelSession = mutation({
  args: { sessionId: v.id('sessions'), anonKey: v.optional(v.string()) },
  handler: async (ctx, { sessionId, anonKey }) => {
    const s = await ctx.db.get(sessionId);
    if (!s) return true;
    if (s.status !== 'active') return true;
    const identityUserId = await resolveExistingUserId(ctx);
    const ownsUserSession = s.userId !== undefined && identityUserId !== undefined && String(s.userId) === String(identityUserId);
    const ownsAnonSession = s.anonKey !== undefined && anonKey !== undefined && s.anonKey === anonKey;
    if (!ownsUserSession && !ownsAnonSession) throw new Error('Unauthorized');
    await ctx.db.delete(sessionId);
    return true;
  },
});

export const historyForUser = query({
  args: { userId: v.id('users') },
  returns: v.array(v.any()),
  handler: async (ctx, { userId }) => {
    const user = await getCurrentUser(ctx);
    if (!user || user._id !== userId) {
      throw new Error('Unauthorized');
    }

    return await ctx.db
      .query('sessions')
      .withIndex('by_user_started', (q) => q.eq('userId', userId))
      .collect();
  },
});


export const getProgressionsForExercises = query({
  args: { exerciseIds: v.array(v.id('exercises')) },
  handler: async (ctx, { exerciseIds }) => {
    const result: Record<string, any> = {};
    const effectiveUserId = await resolveExistingUserId(ctx);
    if (!effectiveUserId) return result;
    for (const exId of exerciseIds) {
      const prof = await ctx.db
        .query('progressionProfiles')
        .withIndex('by_user_exercise', q => q.eq('userId', effectiveUserId).eq('exerciseId', exId))
        .first();
      if (prof) {
        result[exId] = prof;
      }
    }
    return result;
  },
});

async function getTemplateWithExercises(ctx: any, templateId: any) {
  const template = await ctx.db.get(templateId);
  if (!template) return null;
  const exerciseIds = Array.from(new Set<any>(template.items.map((item: any) => item.exerciseId)));
  const exercises = (await Promise.all(exerciseIds.map((id: any) => ctx.db.get(id)))).filter(Boolean);
  return { template, exercises };
}

export const getSetupBaseData = query({
  args: {
    templateId: v.id('templates'),
  },
  handler: async (ctx, { templateId }) => {
    return await getTemplateWithExercises(ctx as any, templateId);
  },
});

export const getSetupData = query({
  args: {
    templateId: v.id('templates'),
    anonKey: v.optional(v.string()),
  },
  handler: async (ctx, { templateId, anonKey }) => {
    const template = await ctx.db.get(templateId);
    if (!template) return null;

    const exerciseIds = Array.from(new Set<any>(template.items.map((item: any) => item.exerciseId)));
    const effectiveUserId = await resolveExistingUserId(ctx);
    const progressions: Record<string, any> = {};
    const latestCompleted: Record<string, number> = {};
    const latestAssessments: Record<string, any> = {};

    if (effectiveUserId) {
      const profiles = await Promise.all(exerciseIds.map(async (exId: any) => {
        const prof = await ctx.db
          .query('progressionProfiles')
          .withIndex('by_user_exercise', (q: any) => q.eq('userId', effectiveUserId).eq('exerciseId', exId))
          .first();
        return { exId, prof };
      }));
      for (const { exId, prof } of profiles) {
        if (prof) {
          progressions[exId] = prof;
          if (prof.lastCompletedWeightKg !== undefined) latestCompleted[exId] = prof.lastCompletedWeightKg;
        }
      }
    }

    const [assessments, sessions] = await Promise.all([
      Promise.all(exerciseIds.map(async (exId: any) => ({
        exId,
        latest: await getLatestAssessment(ctx as any, exId, effectiveUserId, anonKey),
      }))),
      getRecentSessions(ctx as any, effectiveUserId, anonKey, SETUP_RECENT_SESSION_LIMIT),
    ]);
    for (const { exId, latest } of assessments) {
      if (latest) latestAssessments[exId] = latest;
    }

    const latestCompletedSets: Record<string, { weightKg: number; reps: number; completedAt: number }> = {};
    for (const exId of exerciseIds) {
      for (const session of sessions) {
        const exercise = session.exercises.find((ex: any) => ex.exerciseId === exId);
        const lastSet = exercise && findLastCompletedSet(exercise.sets);
        if (!lastSet) continue;
        latestCompletedSets[exId] = { ...lastSet, completedAt: lastSet.completedAt ?? session.startedAt };
        latestCompleted[exId] ??= lastSet.weightKg;
        break;
      }
    }

    return {
      progressions,
      // Still read by app versions released before latestCompletedSets existed.
      latestCompleted,
      latestCompletedSets,
      latestAssessments,
    };
  },
});

export const getLatestCompletedWeights = query({
  args: { anonKey: v.optional(v.string()), exerciseIds: v.array(v.id('exercises')) },
  handler: async (ctx, { anonKey, exerciseIds }) => {
    const result: Record<string, number> = {};
    const effectiveUserId = await resolveExistingUserId(ctx);

    if (effectiveUserId) {
      for (const exId of exerciseIds) {
        const prof = await ctx.db
          .query('progressionProfiles')
          .withIndex('by_user_exercise', q => q.eq('userId', effectiveUserId).eq('exerciseId', exId))
          .first();
        if (prof?.lastCompletedWeightKg !== undefined) {
          result[exId] = prof.lastCompletedWeightKg;
        }
      }
    }

    const missingLatest = exerciseIds.some((exId: any) => result[exId] === undefined);
    const sessions = missingLatest ? await getRecentSessions(ctx as any, effectiveUserId, anonKey) : [];

    for (const exId of exerciseIds) {
      if (result[exId] !== undefined) continue;
      for (const s of sessions) {
        const ex = (s.exercises || []).find((e: any) => e.exerciseId === exId);
        if (!ex) continue;
        const w = findLastCompletedSet(ex.sets)?.weightKg;
        if (w !== undefined) {
          result[exId] = w;
          break;
        }
      }
    }

    return result;
  },
});


