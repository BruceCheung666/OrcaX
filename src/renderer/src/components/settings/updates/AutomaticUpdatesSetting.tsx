import { useId, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  AUTOMATIC_UPDATE_MODES,
  automaticUpdateSettingsForMode,
  resolveAutomaticUpdateMode,
  type AutomaticUpdateMode
} from '../../../../../shared/updater/automatic-update-mode'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../ui/tooltip'
import { SettingsRow, SettingsSegmentedControl } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import {
  getAutomaticUpdateModeDescription,
  getAutomaticUpdateModeLabel,
  getAutomaticUpdatesSettingCopy
} from './automatic-updates-copy'
import { getAutomaticUpdatesSearchEntry } from './updates-search'
import { appStoreActions } from '@/store/actions'

export function AutomaticUpdatesSetting({
  forceVisible = false
}: { forceVisible?: boolean } = {}): React.JSX.Element {
  const t = useTranslate()
  const mode = useAppStoreKey('settings', (settings) => resolveAutomaticUpdateMode(settings))
  const settingsLoaded = useAppStoreKey('settings', (settings) => settings !== null)
  const updateSettings = appStoreActions.updateSettingsOrThrow
  const labelId = useId()
  const descriptionId = useId()
  const [saving, setSaving] = useState(false)
  const { title, description } = getAutomaticUpdatesSettingCopy(t)

  function selectMode(next: AutomaticUpdateMode): void {
    if (next === mode) {
      return
    }
    setSaving(true)
    void updateSettings(automaticUpdateSettingsForMode(next))
      .catch(() => {
        toast.error(t('settings.automaticUpdates.saveFailed', 'Could not save automatic updates.'))
      })
      .finally(() => setSaving(false))
  }

  const modeDescription = getAutomaticUpdateModeDescription(mode, t)

  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={getAutomaticUpdatesSearchEntry().keywords}
      forceVisible={forceVisible}
    >
      <SettingsRow
        label={
          <Tooltip>
            <TooltipTrigger asChild>
              <span id={labelId}>{title}</span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4} className="max-w-xs">
              {modeDescription}
            </TooltipContent>
          </Tooltip>
        }
        control={
          <Tooltip>
            {/* A wrapper is the trigger: focus on any mode bubbles to it, and the tooltip's
                  data-state can't replace the control's own. */}
            <TooltipTrigger asChild>
              <span className="inline-flex">
                <SettingsSegmentedControl
                  value={mode}
                  onChange={selectMode}
                  ariaLabelledBy={labelId}
                  ariaDescribedBy={descriptionId}
                  size="sm"
                  options={AUTOMATIC_UPDATE_MODES.map((option) => ({
                    value: option,
                    label: getAutomaticUpdateModeLabel(option, t),
                    disabled: !settingsLoaded || saving
                  }))}
                />
              </span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={4} className="max-w-xs">
              {modeDescription}
            </TooltipContent>
          </Tooltip>
        }
      />
      <span id={descriptionId} className="sr-only">
        {modeDescription}
      </span>
    </SearchableSetting>
  )
}
