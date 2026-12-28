import { useAppToast } from '@/components/AppToast';
import { api } from '@/convex/_generated/api';
import { useAnonKey } from '@/hooks/useAnonKey';
import { useUser } from '@clerk/clerk-expo';
import { useConvexAuth, useMutation } from 'convex/react';
import { useEffect, useRef } from 'react';

export default function AuthSync() {
  const { isSignedIn, user } = useUser();
  const { isLoading: convexLoading, isAuthenticated: convexAuthenticated } = useConvexAuth();
  const { anonKey, isLoaded: isAnonKeyLoaded } = useAnonKey();
  const { showToast } = useAppToast();
  const getOrCreate = useMutation(api.users.getOrCreate);
  const claimGuestData = useMutation(api.users.claimGuestData);
  const lastSyncedId = useRef<string | null>(null);

  useEffect(() => {
    const run = async () => {
      if (isSignedIn === false) lastSyncedId.current = null;
      if (!isSignedIn || !user || !isAnonKeyLoaded) return;
      if (convexLoading) return;
      if (!convexAuthenticated) return;
      if (lastSyncedId.current === user.id) return;
      lastSyncedId.current = user.id;

      try {
        await getOrCreate({
          clerkUserId: user.id,
          displayName: user.fullName ?? user.firstName ?? user.username ?? undefined,
          imageUrl: user.imageUrl ?? undefined,
        });
        if (!anonKey) return;
        const { completedWorkouts } = await claimGuestData({ anonKey });
        if (completedWorkouts > 0) {
          showToast(`Added ${completedWorkouts} guest workout${completedWorkouts === 1 ? '' : 's'} to your account`);
        }
      } catch {
        lastSyncedId.current = null;
      }
    };

    void run();
  }, [isSignedIn, user, anonKey, isAnonKeyLoaded, getOrCreate, claimGuestData, showToast, convexLoading, convexAuthenticated]);

  return null;
}
