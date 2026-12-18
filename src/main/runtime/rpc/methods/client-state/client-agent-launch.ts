import { defineMethod, InvalidArgumentError, type RpcContext } from '../../core'
import { isPersonCaller } from '../orchestration/access/worker-approval-access'
import {
  AgentLaunchSettingsMutation,
  CodexProfileTool
} from '../../../../../shared/rpc-contract/agent-launch/agent-launch-settings-params'

function assertProfileEditor(context: RpcContext): void {
  if (
    !isPersonCaller(context) ||
    context.plugin ||
    context.clientKind === 'mobile' ||
    (context.callerScope?.kind === 'runtime-paired' && context.callerScope.browser)
  ) {
    throw new InvalidArgumentError('Use Codex profile settings on the desktop app.')
  }
}

export const CLIENT_AGENT_LAUNCH_METHODS = [
  defineMethod({
    name: 'settings.getAgentLaunch',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => ({ settings: runtime.getClientAgentLaunchSettings() })
  }),
  defineMethod({
    name: 'settings.codexProfile',
    permission: 'settings-write',
    share: 'not-shared',
    params: CodexProfileTool,
    handler: async (params, context) => {
      assertProfileEditor(context)
      const { codexProfileTool } = await import('../../../../codex/profiles/codex-profile-tools')
      return codexProfileTool(params, () => context.runtime.requireStore().getSettings())
    }
  }),
  defineMethod({
    name: 'settings.mutateAgentLaunch',
    permission: 'settings-write',
    share: 'not-shared',
    params: AgentLaunchSettingsMutation,
    handler: async (params, context) => {
      if (params.type === 'save-codex-profile' || params.type === 'remove-codex-profile') {
        assertProfileEditor(context)
      }
      return { settings: await context.runtime.mutateClientAgentLaunchSettings(params) }
    }
  })
]
