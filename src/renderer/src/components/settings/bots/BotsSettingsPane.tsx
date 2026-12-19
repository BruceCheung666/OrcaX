import type { ReactNode } from 'react'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { botQueueFollowUps } from '../../../../../shared/bots/bot-follow-up-behavior'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsGroup, SettingsGroupHeader } from '../section-layout/SettingsGroup'
import { WorkspaceCleanupSettingsPane } from '../workspace-cleanup/WorkspaceCleanupSettingsPane'
import { getWorkspaceCleanupSettingsSearchParts } from '../workspace-cleanup/workspace-cleanup-settings-search'
import { useBotSettingsComputers } from './bot-settings-computers'
import { BotComputerGroup } from './BotSettingsGroups'

export function BotsSettingsPane({
  settings,
  updateSettings,
  updateCleanupSettings,
  cleanupHostScope,
  cleanupHostPicker
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  updateCleanupSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
  cleanupHostScope: SettingsHostScope
  cleanupHostPicker?: ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const computers = useBotSettingsComputers()
  const enabled = settings.botsEnabled !== false
  const query = useAppStoreKey('settingsSearchQuery')
  const showCleanup = matchesSettingsSearch(query, [
    getWorkspaceCleanupSettingsSearchParts().botWorkspaces
  ])
  const enableRow = (
    <SettingsSwitchRow
      label={t('settings.bots.enable', 'Enable bots')}
      description={t(
        'settings.bots.enableDescription',
        'Show local and remote bots and let local bots receive messages and run automations. Turning this off hides bots but keeps files, memory and chats.'
      )}
      checked={enabled}
      onChange={() => updateSettings({ botsEnabled: !enabled })}
    />
  )
  return (
    <div className="flex flex-col gap-10">
      <SettingsGroup>
        {enableRow}
        {enabled ? (
          <SettingsSwitchRow
            label={t('settings.bots.askAgentSwitch', 'Ask before switching a bot’s agent')}
            description={t(
              'settings.bots.askAgentSwitchDescription',
              'Switching agents in Home Chat also changes the bot’s default agent.'
            )}
            checked={!settings.skipBotAgentSwitchConfirm}
            onChange={() =>
              updateSettings({ skipBotAgentSwitchConfirm: !settings.skipBotAgentSwitchConfirm })
            }
          />
        ) : null}
        {enabled ? (
          <SettingsSwitchRow
            label={t('settings.bots.queueFollowUps', 'Queue follow-ups while a bot works')}
            description={t(
              'settings.bots.queueFollowUpsDescription',
              'Wait until the bot finishes. When off, it reads follow-ups at its next step. Slack is unaffected.'
            )}
            checked={botQueueFollowUps(settings)}
            onChange={() =>
              updateSettings({ botFollowUps: botQueueFollowUps(settings) ? 'steer' : 'queue' })
            }
          />
        ) : null}
      </SettingsGroup>
      {showCleanup ? (
        <div className="space-y-3">
          <SettingsGroupHeader
            title={t('components.settings.workspaceCleanup.automatic.title', 'Automatic cleanup')}
            action={cleanupHostPicker}
            wrapAction
          />
          <WorkspaceCleanupSettingsPane
            key={runtimeTargetEnvironmentId(cleanupHostScope.target) ?? 'local'}
            hostScope={cleanupHostScope}
            settings={settings}
            updateSettings={updateCleanupSettings}
            botRuleOnly
          />
        </div>
      ) : null}
      {enabled
        ? computers.map((computer) => (
            <BotComputerGroup key={computer.hostId} computer={computer} />
          ))
        : null}
    </div>
  )
}
