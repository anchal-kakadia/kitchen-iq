import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';

import { rotateDeviceToken } from './reminder-service';

// Notifications contain no ingredient names or private profile information.
// Only the known expiry kind can navigate; never follow a remote arbitrary URL.
export function NotificationNavigation({ enabled }: { enabled: boolean }) {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!enabled) return;
    const listener = Notifications.addPushTokenListener((token) => {
      void rotateDeviceToken(token).catch(() => { console.warn('push_token_rotation_failed'); });
    });
    return () => listener.remove();
  }, [enabled]);
  useEffect(() => {
    Notifications.setNotificationHandler({ handleNotification: async (notification) => ({
      shouldShowBanner: enabled && notification.request.content.data?.kind === 'expiry',
      shouldShowList: enabled && notification.request.content.data?.kind === 'expiry',
      shouldPlaySound: false, shouldSetBadge: false,
    }) });
    return () => Notifications.setNotificationHandler(null);
  }, [enabled]);
  useEffect(() => {
    if (!enabled || response?.notification.request.content.data?.kind !== 'expiry') return;
    router.push('/pantry');
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  }, [enabled, response]);
  return null;
}
