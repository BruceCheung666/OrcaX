import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import type { RpcSendParams } from '#shared/rpc-contract/rpc-send-params'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export function updateGitMemberReview(
  target: RuntimeClientTarget,
  id: string,
  expectedBranch: string,
  updates: RpcSendParams<'git.setMemberReview'>['updates']
) {
  return callRuntimeRpc(
    target,
    'git.setMemberReview',
    { worktree: toRuntimeWorktreeSelector(id), expectedBranch, updates },
    { timeoutMs: 15_000 }
  )
}
