import { THIRD_PARTY_CODEX } from '../../../../src/shared/agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../../src/shared/agent-accounts/codex/codex-providers'
import {
  providerUnavailableMessage,
  providerUpdateMessage
} from '../../agents/mobile-codex-providers'
import { readNewWorktreeRuntimeCapabilities } from './worktree-create-capability'
// A project group's folder workspace from New workspace: agent.launch when an agent starts in it, else
// folderWorkspace.create. Never resent: each create makes a new workspace, so a lost reply is reported, not retried.
import * as z from 'zod'
import type { TuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent'
import { folderWorkspaceKey } from '../../../../src/shared/workspace/identity/workspace-scope'
import { errorMessage } from '../../../../src/shared/errors/error-message'
import { translate } from '../../i18n/mobile-i18n'
import { readAgentLaunchCreateOutcome } from '../../session/agent-launch/agent-launch-request'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { isRpcDeliveryUnknown } from '../../transport/rpc/rpc-delivery-ambiguity'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'
import { agentLaunchRun } from './mobile-workspace-create-operations'
import { WORKTREE_CREATE_TIMEOUT_MS } from './workspace-create-timeout'

const folderWorkspaceCreateRun = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'folderWorkspace.create',
    method: 'folderWorkspace.create',
    acceptance: 'require-result-or-throw-message',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'created-folder-workspace',
      z.looseObject({
        folderWorkspace: z.looseObject({ id: z.string(), name: z.string() }),
        warning: z.string().optional(),
        setupTrustMismatch: z.unknown().optional()
      })
    )
  })
)

export type GroupWorkspaceCreateResult =
  | { worktreeId: string; name: string; warning?: string }
  | { error: string; uncertain: boolean }

function setupSkippedNotice(): string {
  return translate(
    'newWorkspace.groupSetupSkipped',
    'Setup didn’t run because this group’s setup isn’t approved on that computer yet.'
  )
}

export async function createGroupWorkspace(args: {
  client: RpcClient
  projectGroupId: string
  /** Empty: the host names it "<group> workspace", as the desktop does. */
  name: string
  agent: TuiAgent | null
  codexProviderId?: string
}): Promise<GroupWorkspaceCreateResult> {
  const create = { projectGroupId: args.projectGroupId, ...(args.name ? { name: args.name } : {}) }
  try {
    if (args.agent) {
      if (args.agent === THIRD_PARTY_CODEX) {
        const support = (await readNewWorktreeRuntimeCapabilities(args.client))?.agentLaunch
        if (!support || !support.supportsCodexProviders) {
          return { error: providerUpdateMessage(), uncertain: false }
        }
        if (!isCodexProviderId(args.codexProviderId)) {
          return { error: providerUnavailableMessage(), uncertain: false }
        }
      }
      const reply = agentLaunchRun.interpret(
        await agentLaunchRun.request(
          args.client,
          {
            agent: args.agent,
            ...(args.codexProviderId ? { codexProviderId: args.codexProviderId } : {}),
            target: { kind: 'create-folder-workspace', create }
          },
          { timeoutMs: WORKTREE_CREATE_TIMEOUT_MS }
        )
      )
      if (args.codexProviderId && reply.codexProviderId !== args.codexProviderId) {
        return { error: providerUnavailableMessage(), uncertain: true }
      }
      const outcome = readAgentLaunchCreateOutcome(reply)
      if (!outcome) {
        return {
          error: translate(
            'newWorkspace.groupCreateUnconfirmed',
            'The computer didn’t say which workspace it made. Check your workspaces before creating another.'
          ),
          uncertain: false
        }
      }
      return { name: args.name, ...outcome }
    }
    const created = folderWorkspaceCreateRun.interpret(
      await folderWorkspaceCreateRun.request(args.client, create, {
        timeoutMs: WORKTREE_CREATE_TIMEOUT_MS
      })
    )
    const warning = [created.warning, created.setupTrustMismatch ? setupSkippedNotice() : '']
      .filter(Boolean)
      .join(' ')
    return {
      worktreeId: folderWorkspaceKey(created.folderWorkspace.id),
      name: created.folderWorkspace.name,
      ...(warning ? { warning } : {})
    }
  } catch (error) {
    return {
      error: errorMessage(error),
      uncertain: isRpcDeliveryUnknown(error)
    }
  }
}
