import { useAgentMenuSetDefault } from '@/components/agent/launch-menu/use-agent-menu-set-default'
import type { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { NewWorkspaceComposerCardProps } from './new-workspace-composer-card-props'

type Observation = Pick<
  ReturnType<typeof useAgentMenuObservation>,
  'model' | 'preferences' | 'preferencesInherited'
>

/** The rows' host default and list govern picks; until a paired server states them, this computer's apply. Set as default saves to the same place. */
export function useComposerAgentPreferences(
  observation: Observation,
  settings: Pick<GlobalSettings, 'defaultTuiAgent' | 'disabledTuiAgents'> | null
): Pick<
  NewWorkspaceComposerCardProps,
  'defaultTuiAgent' | 'disabledTuiAgents' | 'onSetDefaultAgent'
> {
  const preferences = observation.preferencesInherited ? settings : observation.preferences
  const onSetDefaultAgent = useAgentMenuSetDefault(observation)
  return {
    defaultTuiAgent: preferences?.defaultTuiAgent,
    disabledTuiAgents: preferences?.disabledTuiAgents,
    onSetDefaultAgent
  }
}
