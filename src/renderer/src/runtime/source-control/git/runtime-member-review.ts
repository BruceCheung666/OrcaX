import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WorkspaceGitReview } from '../../../../../shared/workspace/workspace-git-review'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export function updateGitMemberReview(
  target: RuntimeClientTarget,
  id: string,
  expectedBranch: string,
  updates: object
) {
  return callRuntimeRpc<{ review: WorkspaceGitReview }>(
    target,
    'git.setMemberReview',
    { worktree: toRuntimeWorktreeSelector(id), expectedBranch, updates },
    { timeoutMs: 15_000 }
  )
}
