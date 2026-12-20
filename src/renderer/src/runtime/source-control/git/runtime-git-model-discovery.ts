import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import { codexTextRouteError } from './codex-text-route'
import { TEXT_GENERATION_CLIENT_TIMEOUT_MS } from '../../../../../shared/text-generation/text-generation-client-timeout'
import {
  canUsePathBasedGitIpc,
  resolveLocalWorktreePath,
  type RuntimeDiscoverCommitMessageModelsResult,
  type RuntimeGitContext
} from './runtime-git-client-context'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

// Apart from generation so agent pickers list models without the generation error copy.
export async function discoverRuntimeCommitMessageModels(
  context: RuntimeGitContext,
  agentId: string,
  codexProviderId?: string
): Promise<RuntimeDiscoverCommitMessageModelsResult> {
  const target = context.target
  if (agentId === THIRD_PARTY_CODEX || codexProviderId !== undefined) {
    const error = await codexTextRouteError(context)
    if (error) {
      return { success: false, error }
    }
  }
  if (!context.worktreeId || canUsePathBasedGitIpc(context)) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the preload contract is the same result shape as the runtime RPC.
    return window.api.git.discoverCommitMessageModels({
      agentId,
      ...(codexProviderId !== undefined ? { codexProviderId } : {}),
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId
    }) as Promise<RuntimeDiscoverCommitMessageModelsResult>
  }
  return callRuntimeRpc<RuntimeDiscoverCommitMessageModelsResult>(
    target,
    'git.discoverCommitMessageModels',
    {
      worktree: toRuntimeWorktreeSelector(context.worktreeId),
      agentId,
      ...(codexProviderId !== undefined ? { codexProviderId } : {}),
      ...(context.prefs?.agentCmdOverrides
        ? { agentCmdOverrides: context.prefs.agentCmdOverrides }
        : {})
    },
    { timeoutMs: TEXT_GENERATION_CLIENT_TIMEOUT_MS }
  )
}
