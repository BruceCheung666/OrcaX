import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import { normalizeComputerAwakeMode } from '../../../../../../shared/app-lifecycle/computer-awake-mode'
import { useTranslate } from '../../../../i18n/use-translate'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import {
  getKeepScreenOnDescription,
  getKeepScreenOnSearchKeywords,
  getKeepScreenOnTitle
} from './keep-screen-on-copy'
import { useComputerNeedsScreenOn } from './use-computer-needs-screen-on'

type KeepScreenOnSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}

export function KeepScreenOnSetting({
  settings,
  updateSettings
}: KeepScreenOnSettingProps): React.JSX.Element {
  const t = useTranslate()
  const needsScreenOn = useComputerNeedsScreenOn()
  const awakeOff =
    normalizeComputerAwakeMode(
      settings.computerAwakeMode,
      settings.keepComputerAwakeWhileAgentsRun
    ) === 'off'
  const title = getKeepScreenOnTitle(t)
  const description = getKeepScreenOnDescription(needsScreenOn, t)

  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={getKeepScreenOnSearchKeywords(t)}
    >
      <SettingsSwitchRow
        label={title}
        description={description}
        checked={!awakeOff && (needsScreenOn || settings.keepScreenOn === true)}
        disabled={awakeOff || needsScreenOn}
        onChange={(keepScreenOn) => updateSettings({ keepScreenOn })}
      />
    </SearchableSetting>
  )
}
