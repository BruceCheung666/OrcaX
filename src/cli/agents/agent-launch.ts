import { randomUUID } from 'node:crypto'
import type { AgentLaunchResult } from '#shared/agent-launch/contracts/agent-launch-intent'
import type { AgentForkRequest } from '#shared/rpc-contract/agent-conversation-params'
import { createStructuredAgentSessionOperationId } from '#shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { ORCA_SESSION_ADDRESS_PREFIX } from '#shared/agent-session/identity/orca-session-address-prefix'
import { normalizeAgentReference } from '../tab-reference/copied-tab-reference'
import { withCliAgentLaunchRecovery } from './agent-launch-recovery'
import type { CommandHandler } from '../dispatch/dispatch'
import {
  callAgentLaunch,
  formatAgentLaunch,
  getAgentLaunchCapabilities,
  parseCliAgent,
  readCliAgentLaunch,
  readRetryLaunchFlag,
  readSurfaceFlag
} from './agent-launch-request'
import {
  getOptionalPromptFlag,
  getPresentNonBlankStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  getRequiredWorktreeSelector,
  resolveCurrentWorktreeSelector
} from '../workspace-selection/workspace-selector'

export const AGENT_LAUNCH_HANDLERS: Record<string, CommandHandler> = {
  'agent fork': async ({ flags, client, json, rawArgs }) => {
    const id = normalizeAgentReference(getRequiredStringFlag(flags, 'id'))
    const throughItemId = getPresentNonBlankStringFlag(flags, 'through')
    const surface = readSurfaceFlag(flags) ?? 'chat'
    const prompt = getOptionalPromptFlag(flags)
    const retry = readRetryLaunchFlag(flags)
    if (throughItemId && surface === 'terminal') {
      throw new RuntimeClientError(
        'invalid_argument',
        '--surface terminal can only fork the latest reply. Omit --through or use --surface chat.'
      )
    }
    const operationId = retry ?? createStructuredAgentSessionOperationId(randomUUID)
    const params: AgentForkRequest = { id, throughItemId, prompt, surface, operationId }
    const response = await withCliAgentLaunchRecovery(
      client.call<AgentLaunchResult>('agent.fork', params),
      { operationId, replayed: retry !== undefined, rawArgs, params }
    ).catch((error: unknown) => {
      if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
        throw new RuntimeClientError(
          'incompatible_runtime',
          'Update OrcaX on the execution host to use agent fork.'
        )
      }
      throw error
    })
    const { outcome } = response.result
    const chat = outcome.kind === 'structured' ? { orcaSessionId: outcome.sessionId } : {}
    const result = { ...response.result, ...chat, operationId }
    printResult({ ...response, result }, json, (fork) =>
      [
        formatAgentLaunch(fork),
        ...(fork.orcaSessionId ? [`id: ${ORCA_SESSION_ADDRESS_PREFIX}${fork.orcaSessionId}`] : [])
      ].join('\n')
    )
    if (
      prompt &&
      result.prompt?.outcome !== 'journaled' &&
      result.prompt?.outcome !== 'handed-to-terminal'
    ) {
      process.exitCode = 1
    }
  },
  'agent launch': async ({ flags, client, cwd, json, rawArgs }) => {
    const launch = readCliAgentLaunch(flags, parseCliAgent(getRequiredStringFlag(flags, 'agent')), {
      createsWorktree: false
    })
    if (client.isRemote && !flags.has('worktree')) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Remote agent launch requires --worktree because the client cwd cannot identify a server worktree. Run `orca worktree ps --environment <host> --json` and pass --worktree id:<worktreeId>.'
      )
    }
    const selector = flags.get('worktree')
    const current = selector === undefined || selector === 'active' || selector === 'current'
    const worktree = current
      ? await resolveCurrentWorktreeSelector(cwd, client, { agent: launch.agent })
      : await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
    const capabilities = await getAgentLaunchCapabilities(client)
    if (!capabilities) {
      if (launch.operationId) {
        throw new RuntimeClientError(
          'agent_session_operation_unknown',
          'This host cannot replay the earlier launch. Return to the original execution host; do not retry without --retry-launch.'
        )
      }
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This OrcaX host cannot start agents from the CLI. Update OrcaX on the execution host.'
      )
    }
    const result = await callAgentLaunch(
      client,
      launch,
      {
        target: { kind: 'existing', worktree },
        presentation: flags.get('focus') === true ? 'focused' : 'background'
      },
      capabilities,
      rawArgs
    )
    printResult(result, json, formatAgentLaunch)
  }
}
