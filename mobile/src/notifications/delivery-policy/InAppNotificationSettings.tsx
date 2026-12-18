import { useEffect, useState } from 'react'
import { MobileSwitch } from '../../components/controls/MobileSwitch'
import { ListRow } from '../../components/list/ListGroup'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { SettingsNote, SettingsSection } from '../../settings/settings-screen-frame'
import {
  loadInAppNotificationsEnabled,
  saveInAppNotificationsEnabled
} from './in-app-notification-preference'

export function InAppNotificationSettings({ first = false }: { first?: boolean }) {
  const t = useMobileTranslation()
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    void loadInAppNotificationsEnabled().then(setEnabled)
  }, [])
  async function change(value: boolean): Promise<void> {
    setSaving(true)
    setFailed(false)
    try {
      await saveInAppNotificationsEnabled(value)
      setEnabled(value)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const label = t('notifications.inApp.title', 'In-app alerts')
  return (
    <>
      <SettingsSection
        first={first}
        footer={t(
          'notifications.inApp.description',
          'Show alerts while the app is open and connected to your computer. No system permission or push gateway is needed.'
        )}
      >
        <ListRow
          title={label}
          accessory={
            <MobileSwitch
              testID="notification-in-app"
              accessibilityLabel={label}
              disabled={enabled === null || saving}
              value={enabled ?? true}
              onValueChange={(value) => void change(value)}
            />
          }
        />
      </SettingsSection>
      {failed ? (
        <SettingsNote error>
          {t(
            'settings.notificationSettingsScreen.saveFailed',
            'Could not save notification settings. Try again.'
          )}
        </SettingsNote>
      ) : null}
    </>
  )
}
