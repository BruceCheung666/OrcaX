import { resolveConfiguredGitPushTarget } from '../../../../shared/git/remotes/git-push-target-resolution'
import { workspaceSyncTarget } from '../../../../shared/project/source-control/workspace-git-sync'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { invalidateGitUpstreamStatusReads } from '../../../git/source-control/upstream/upstream'
import { gitFetch } from '../../../git/remotes/remote'
import { readOperationInProgress } from '../../../git/source-control/mutations/git-conflict-operation'
import { runWithGitReadCacheInvalidation } from '../../../git/source-control/git-read-cache-invalidation'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { collectMultiRepoWorkspaceStatus } from '../source-control/multi-repo-status-aggregator'
import { runCompanionMutation } from './project-worktree-companion-actions'
import { assertMemberIdentity, reviewedStatus } from './reviewed-member-action'

export async function syncWorkspaceMember(
  store: Pick<RuntimeStore, 'getWorktreeMetaForHost'>,
  worktreeId: string,
  params: { memberRootPath: string; expectedStatus?: string }
) {
  return runCompanionMutation(store, worktreeId, params.memberRootPath, async (member) => {
    const cwd = member.checkoutPath
    const options = {
      wslDistro: parseWslUncPath(cwd)?.distro,
      admissionTier: 'interactive' as const
    }
    const git = (args: string[]) => gitExecFileAsync(args, { cwd, ...options })
    const assertReady = async () => {
      await assertMemberIdentity(member)
      if (await readOperationInProgress(cwd, options)) {
        throw new Error('Finish the current Git operation before syncing.')
      }
    }

    const before = await reviewedStatus(member, params.expectedStatus)
    const target = workspaceSyncTarget(before)
    if (!target) {
      throw new Error(
        'Sync requires a clean checkout tracking the same branch on a remote, without diverging commits.'
      )
    }
    const { remoteName, branchName, head } = target
    const verifyRemote = async () => {
      const push = await resolveConfiguredGitPushTarget(git)
      if (
        push.kind !== 'target' ||
        push.remote !== remoteName ||
        push.refspec !== `HEAD:${branchName}`
      ) {
        throw new Error('Push and pull targets differ. Sync this repository separately.')
      }
    }
    await assertReady()
    await verifyRemote()
    await gitFetch(cwd, { remoteName, branchName }, options)
    const snapshot = await collectMultiRepoWorkspaceStatus({
      workspaceRoot: cwd,
      explicitMembers: [member],
      discoverNested: false
    })
    const after = snapshot.repositories[0]
    if (
      !after ||
      after.head !== head ||
      after.branch !== branchName ||
      after.upstream !== before.upstream ||
      !workspaceSyncTarget(after)
    ) {
      throw new Error(
        'The checkout changed or the branches diverged. Refresh and review this repository.'
      )
    }
    // Git can still print the configured upstream in status after the remote branch was deleted.
    const upstream = (await git(['rev-parse', '--verify', '@{upstream}^{commit}'])).stdout.trim()
    await assertReady()
    if (after.behind > 0) {
      await runWithGitReadCacheInvalidation(() =>
        git(['merge', '--ff-only', '--no-edit', upstream])
      )
      return { action: 'pulled' as const }
    }
    if (after.ahead > 0) {
      await verifyRemote()
      // Never publish a commit made after the user reviewed the batch.
      await git(['push', '--', remoteName, `${head}:refs/heads/${branchName}`])
      invalidateGitUpstreamStatusReads()
      return { action: 'pushed' as const }
    }
    return { action: 'current' as const }
  })
}
