import { NotificationDisplayTest } from '../src/settings/notification-display-test'
import { NativeNotificationDeliverySettings } from '../src/settings/native-notification-delivery-settings'
import { useRouter } from 'expo-router'
import NotificationsScreen from '../src/settings/notification-settings-screen'
import { nativeNotificationSettingsOperations } from '../src/settings/native-notification-settings-operations'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'

export default function NativeNotificationsRoute() {
  const t = useMobileTranslation()
  const router = useRouter()
  return (
    <NotificationsScreen
      operations={nativeNotificationSettingsOperations}
      onBack={() => router.back()}
      description={t(
        'app.notifications.description',
        'Your self-hosted gateway sends alerts through Apple or Google even when the app is closed.'
      )}
    >
      {(enabled) => (
        <>
          <NativeNotificationDeliverySettings enabled={enabled} />
          {enabled ? (
            <NotificationDisplayTest onTroubleshoot={() => router.push('/troubleshoot')} />
          ) : null}
        </>
      )}
    </NotificationsScreen>
  )
}
