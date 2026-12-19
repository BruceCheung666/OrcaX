import { resolvePushGatewayOrigin } from '../../../../../shared/network/cloud-service-url'
import { useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getSelfHostedPushSearchEntry } from './mobile-settings-search'
import { useHostSetting } from '../host-scope/use-host-setting'
import {
  LOCAL_SETTINGS_HOST_SCOPE,
  type SettingsHostScope
} from '../host-scope/settings-host-scope'

export function SelfHostedPushSetting({
  owner = LOCAL_SETTINGS_HOST_SCOPE.target
}: {
  owner?: SettingsHostScope['target']
}): React.JSX.Element | null {
  const t = useTranslate()
  const id = useId()
  const local = useAppStoreKey('settings', (settings) => settings?.selfHostedPushUrl ?? '')
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const entry = getSelfHostedPushSearchEntry()
  const updateFailedMessage = t(
    'settings.mobile.pushFailed',
    'Could not save the push service address.'
  )
  const { setting, readOnly, update } = useHostSetting({
    owner,
    settingKey: 'selfHostedPushUrl',
    localSettings: { selfHostedPushUrl: local },
    updateLocalSettings: (patch) => appStoreActions.updateSettingsOrThrow(patch),
    updateFailedMessage
  })
  if (setting.state !== 'ready' || readOnly) {
    return null
  }
  const saved = setting.value
  const value = draft ?? saved

  async function save(url: string): Promise<void> {
    if (saving || saved === url) {
      return
    }
    if (url && !resolvePushGatewayOrigin(url)) {
      setError(
        t(
          'settings.mobile.pushInvalid',
          'Enter an HTTPS server address without a path, credentials, query or fragment. HTTP is allowed only on localhost.'
        )
      )
      return
    }
    setSaving(true)
    setError(null)
    try {
      await update(url)
      setDraft(null)
    } catch {
      setError(updateFailedMessage)
    }
    setSaving(false)
  }

  return (
    <SearchableSetting {...entry}>
      <SettingsRow
        htmlFor={id}
        label={entry.title}
        description={entry.description}
        descriptionId={`${id}-description`}
        note={
          error && (
            <p role="alert" id={`${id}-error`} className="text-xs text-destructive">
              {error}
            </p>
          )
        }
        control={
          <form
            noValidate
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void save(value.trim())
            }}
          >
            <Input
              id={id}
              className="w-56 min-w-32 grow"
              type="url"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? `${id}-error` : `${id}-description`}
              disabled={saving}
              value={value}
              onChange={(event) => {
                setDraft(event.target.value)
                setError(null)
              }}
            />
            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" disabled={saving || value.trim() === saved}>
                {t('common.save', 'Save')}
              </Button>
              {saved && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => void save('')}
                >
                  {t('settings.mobile.pushOff', 'Turn off')}
                </Button>
              )}
            </div>
          </form>
        }
      />
    </SearchableSetting>
  )
}
