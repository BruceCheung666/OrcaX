import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import { defineMethod, InvalidArgumentError } from '../../core'
import { isPersonCaller } from '../orchestration/access/worker-approval-access'
import { CodexProviderRequest } from '#shared/rpc-contract/agent-launch/codex-provider-params'
import { manageCodexProviders } from '../../../client/settings/runtime-codex-providers'
import { AgentLaunchSettingsMutation } from '#shared/rpc-contract/agent-launch/agent-launch-settings-params'

export const AGENT_LAUNCH_SETTINGS_METHODS = [
  defineMethod({
    name: 'settings.getAgentLaunch',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused', viewWindow: 'own-fact' },
    params: null,
    handler: (_params, { runtime }): RpcResultByMethod['settings.getAgentLaunch'] => ({
      settings: runtime.parts.commands.clientSettings.getAgentLaunch()
    })
  }),
  defineMethod({
    name: 'settings.codexProviders',
    permission: 'settings-write',
    callers: { phone: 'refused', teammate: 'refused' },
    share: 'not-shared',
    params: CodexProviderRequest,
    handler: (params, context) => {
      if (
        context.plugin ||
        !isPersonCaller(context) ||
        (context.callerScope?.kind === 'runtime-paired' && context.callerScope.browser)
      ) {
        throw new InvalidArgumentError('Manage Codex providers from OrcaX Settings.')
      }
      return manageCodexProviders(context.runtime.parts.host.requireStore(), params)
    }
  }),
  defineMethod({
    name: 'settings.mutateAgentLaunch',
    permission: 'settings-write',
    callers: { phone: 'refused', teammate: 'refused' },
    share: 'not-shared',
    params: AgentLaunchSettingsMutation,
    handler: async (
      params,
      { runtime }
    ): Promise<RpcResultByMethod['settings.mutateAgentLaunch']> => ({
      settings: await runtime.parts.commands.clientSettings.mutateAgentLaunch(params)
    })
  })
] as const
