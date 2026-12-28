import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';

import { requestNotificationPermission } from '@/utils/notificationPermission';

/** Alerts at `restEndsAt` if the app is in the background. iOS and Android hide it while the app is open. */
export function useRestEndNotification(restEndsAt: number | null) {
  useEffect(() => {
    if (restEndsAt === null) return;
    let isCurrent = true;
    let notificationId: string | undefined;

    const schedule = async () => {
      if (!(await requestNotificationPermission('restTimer'))) return;
      if (!isCurrent || restEndsAt <= Date.now()) return;
      notificationId = await Notifications.scheduleNotificationAsync({
        content: { title: 'Rest complete', body: 'Ready for your next set', sound: true },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: restEndsAt },
      });
      if (!isCurrent) await Notifications.cancelScheduledNotificationAsync(notificationId);
    };
    schedule().catch((error) => console.warn('Failed to schedule rest alert:', error));

    return () => {
      isCurrent = false;
      if (notificationId) Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => {});
    };
  }, [restEndsAt]);
}
