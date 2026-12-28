import { v } from 'convex/values';
import { mutation, query } from './_generated/server';
import { ensureCurrentUser } from './lib/auth';

export const getOrCreate = mutation({
  args: {
    clerkUserId: v.string(),
    displayName: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query('users')
      .withIndex('by_clerk_id', q => q.eq('clerkUserId', args.clerkUserId))
      .first();
    if (existing) {
      const patch: { displayName?: string; imageUrl?: string } = {};
      if (args.displayName !== undefined && args.displayName !== existing.displayName) {
        patch.displayName = args.displayName;
      }
      if (args.imageUrl !== undefined && args.imageUrl !== existing.imageUrl) {
        patch.imageUrl = args.imageUrl;
      }
      if (Object.keys(patch).length > 0) {
        await ctx.db.patch(existing._id, patch);
      }
      return existing._id;
    }
    const now = Date.now();
    return await ctx.db.insert('users', {
      clerkUserId: args.clerkUserId,
      displayName: args.displayName,
      imageUrl: args.imageUrl,
      createdAt: now,
    });
  },
});

export const claimGuestData = mutation({
  args: { anonKey: v.string() },
  returns: v.object({ completedWorkouts: v.number() }),
  handler: async (ctx, { anonKey }) => {
    const user = await ensureCurrentUser(ctx);
    const owner = { userId: user._id, anonKey: undefined };

    const sessions = await ctx.db
      .query('sessions')
      .withIndex('by_anon_started', (q) => q.eq('anonKey', anonKey))
      .collect();
    const guestSessions = sessions.filter((session) => session.userId === undefined);
    for (const session of guestSessions) {
      await ctx.db.patch(session._id, owner);
    }

    const assessments = await ctx.db
      .query('assessments')
      .withIndex('by_anon_created', (q) => q.eq('anonKey', anonKey))
      .collect();
    for (const assessment of assessments) {
      if (assessment.userId === undefined) await ctx.db.patch(assessment._id, owner);
    }

    return { completedWorkouts: guestSessions.filter((session) => session.status === 'completed').length };
  },
});

export const me = query({
  args: { clerkUserId: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query('users')
      .withIndex('by_clerk_id', q => q.eq('clerkUserId', args.clerkUserId))
      .first();
  },
});


