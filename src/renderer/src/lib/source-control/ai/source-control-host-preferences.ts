import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { useMemo } from 'react'
import { useAgentMenuLaunchFacts } from '@/components/agent/launch-menu/agent-menu-launch-facts'
import {
  readAgentLaunchPreferencesForWorkspace,
  useHostAgentMenuSettings
} from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { isInheritedAgentLaunchPreferences } from '@/runtime/agent-launch-settings/host-agent-launch-preferences-resource'
import { useShallow } from '@/store/shallow'
import type { AppState } from '@/store/types'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'

const NO_DISABLED_AGENTS: TuiAgent[] = []

export function useSourceControlHostPreferences(executionHostId: string, open = false) {
  const facts = useAgentMenuLaunchFacts({ kind: 'floating', executionHostId })
  const desktop = useAppStoreFields(
    ['settings'],
    useShallow(({ settings }) => ({
      defaultTuiAgent: settings?.defaultTuiAgent ?? null,
      disabledTuiAgents: settings?.disabledTuiAgents ?? NO_DISABLED_AGENTS,
      codexProviders: settings?.codexProviders,
      defaultCodexProviderId: settings?.defaultCodexProviderId
    }))
  )
  const { settings, pending, inherited } = useHostAgentMenuSettings(facts, null, true, open)
  const awaitingHost = pending || inherited
  const { defaultTuiAgent, disabledTuiAgents, codexProviders, defaultCodexProviderId } =
    settings ?? {}
  return useMemo(
    () =>
      executionHostId === 'local'
        ? desktop
        : {
            defaultTuiAgent:
              awaitingHost || defaultTuiAgent === undefined
                ? desktop.defaultTuiAgent
                : defaultTuiAgent,
            disabledTuiAgents: awaitingHost
              ? desktop.disabledTuiAgents
              : (disabledTuiAgents ?? desktop.disabledTuiAgents),
            codexProviders: awaitingHost ? undefined : codexProviders,
            defaultCodexProviderId: awaitingHost ? undefined : defaultCodexProviderId
          },
    [
      executionHostId,
      desktop,
      defaultTuiAgent,
      disabledTuiAgents,
      codexProviders,
      defaultCodexProviderId,
      awaitingHost
    ]
  )
}

export function readSourceControlHostSettings(
  state: AppState,
  repo: Pick<Repo, 'connectionId' | 'executionHostId'> | null | undefined
) {
  if (!state.settings || !repo) {
    return state.settings
  }
  const host = readAgentLaunchPreferencesForWorkspace(state, {
    kind: 'floating',
    executionHostId: getRepoExecutionHostId(repo)
  })
  const inherited = isInheritedAgentLaunchPreferences(host)
  return {
    ...state.settings,
    defaultTuiAgent:
      inherited || host.defaultTuiAgent === undefined
        ? state.settings.defaultTuiAgent
        : host.defaultTuiAgent,
    disabledTuiAgents: inherited
      ? state.settings.disabledTuiAgents
      : (host.disabledTuiAgents ?? state.settings.disabledTuiAgents),
    codexProviders: host.codexProviders,
    defaultCodexProviderId: host.defaultCodexProviderId
  }
}
