import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { useConvexAuth, useMutation } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { hasNotificationPermission, requestNotificationPermission } from '@/utils/notificationPermission';

function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
}

function useRegisterPushToken() {
  const registerPushToken = useMutation(api.notifications.registerPushToken);

  return useCallback(async () => {
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );

    await registerPushToken({
      expoPushToken: tokenResponse.data,
      timezone: getDeviceTimezone(),
    });
  }, [registerPushToken]);
}

/**
 * Registers this device once notifications are allowed. Checks again whenever the app becomes active,
 * because permission can be granted by another prompt or in the device settings.
 */
export function usePushNotifications() {
  const { isAuthenticated } = useConvexAuth();
  const register = useRegisterPushToken();

  useEffect(() => {
    if (!isAuthenticated) return;
    let isRegistered = false;
    const registerIfAllowed = async () => {
      if (isRegistered || !(await hasNotificationPermission())) return;
      isRegistered = true;
      try {
        await register();
      } catch (error) {
        isRegistered = false;
        console.warn('Failed to register for notifications:', error);
      }
    };
    void registerIfAllowed();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void registerIfAllowed();
    });
    return () => subscription.remove();
  }, [isAuthenticated, register]);
}

/** Asks for permission in the context of groups, then registers this device. */
export function useEnableGroupNotifications() {
  const register = useRegisterPushToken();

  return useCallback(async (options?: { isUserRequest?: boolean }) => {
    try {
      if (await requestNotificationPermission('groups', options)) await register();
    } catch (error) {
      console.warn('Failed to enable group notifications:', error);
    }
  }, [register]);
}
