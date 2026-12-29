import AsyncStorage from '@react-native-async-storage/async-storage'
import { dismissInAppAlerts } from '../foreground-delivery/foreground-alerts'

const KEY = 'orca:inAppNotifications'
let enabled: boolean | undefined

export async function loadInAppNotificationsEnabled(): Promise<boolean> {
  if (enabled === undefined) {
    const saved = await AsyncStorage.getItem(KEY).catch(() => null)
    enabled ??= saved !== 'false'
  }
  return enabled
}

export async function saveInAppNotificationsEnabled(value: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY, String(value))
  enabled = value
  if (!enabled) {
    dismissInAppAlerts()
  }
}
