import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Alert, Linking, Platform } from 'react-native';

const reasons = {
  restTimer: {
    title: 'Get an alert when rest ends?',
    message: 'z-fit can notify you when it’s time for your next set, even if you’re in another app.',
  },
  groups: {
    title: 'Hear from your group?',
    message: 'z-fit can notify you when a group member finishes a workout, and send a weekly recap.',
  },
};

const askedStorageKey = (reason: keyof typeof reasons) => `z-fit-notifications-asked-${reason}`;

export async function hasNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  return (await Notifications.getPermissionsAsync()).granted;
}

/**
 * Explains why before showing the system prompt. Asks at most once per reason, unless the user
 * has just turned a notification setting on.
 */
export async function requestNotificationPermission(
  reason: keyof typeof reasons,
  { isUserRequest = false } = {},
): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (granted) return true;
  if (isUserRequest) {
    if (canAskAgain) return (await Notifications.requestPermissionsAsync()).granted;
    Alert.alert('Notifications are off', 'Allow notifications for z-fit in your device settings to receive these.', [
      { text: 'Not Now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
    return false;
  }
  if (!canAskAgain || (await AsyncStorage.getItem(askedStorageKey(reason)))) return false;
  await AsyncStorage.setItem(askedStorageKey(reason), 'true');

  const { title, message } = reasons[reason];
  const accepted = await new Promise<boolean>((resolve) => {
    Alert.alert(title, message, [
      { text: 'Not Now', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Continue', onPress: () => resolve(true) },
    ]);
  });
  return accepted && (await Notifications.requestPermissionsAsync()).granted;
}
