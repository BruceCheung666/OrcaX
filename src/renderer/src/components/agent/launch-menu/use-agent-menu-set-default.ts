import { useCallback } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { appStoreActions } from '@/store/actions'
import { mutateHostAgentLaunchSettings } from '@/runtime/agent-launch-settings/agent-launch-settings-transport'
import type { useAgentMenuObservation } from './use-new-tab-agent-menu-rows'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { buildDefaultAgentSettingsUpdate } from '../../../../../shared/agent-launch/choices/default-agent-settings'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'

export function useAgentMenuSetDefault(
  observation: Pick<ReturnType<typeof useAgentMenuObservation>, 'model' | 'preferencesInherited'>
) {
  const { model, preferencesInherited } = observation
  const context = model.state === 'settled' ? model.pickerContext : undefined
  const host = preferencesInherited ? null : parseExecutionHostId(context?.executionHostId)
  const environmentId = host?.kind === 'runtime' ? host.environmentId : undefined
  const pairingRevision = context?.pairingRevision
  const runtimeId = context?.runtimeId ?? undefined
  return useCallback(
    (next: TuiAgent | 'blank'): void => {
      if (!environmentId) {
        void appStoreActions.updateSettings(buildDefaultAgentSettingsUpdate(next))
        return
      }
      mutateHostAgentLaunchSettings(
        { environmentId, pairingRevision, runtimeId },
        { type: 'default', agent: next }
      ).catch((error: unknown) => {
        toast.error(
          error instanceof Error && error.message === 'agent_launch_settings_unsupported'
            ? translate(
                'settings.agents.updateHost',
                'Update this server to edit its agent launch settings.'
              )
            : translate(
                'settings.agents.saveFailed',
                'Couldn’t save agent settings. Check the host connection and try again.'
              )
        )
      })
    },
    [environmentId, pairingRevision, runtimeId]
  )
}
