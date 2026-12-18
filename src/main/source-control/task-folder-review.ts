import { memberReviewKey } from '../../shared/workspace/workspace-git-review'
import { canonicalHostedReviewBranchIdentity } from '../../shared/worktree/hosted-review/hosted-review-links'
import { getLinkedReviewHints } from '../../shared/source-control/hosted-review/hosted-review-link-hints'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import { getRepoIdFromWorktreeId } from '../../shared/worktree/id'
import { gitLabPipelineJobsToPRChecks } from '../../shared/source-control/checks/gitlab/gitlab-pipeline-checks'
import {
  hostedReviewForBranchReply,
  type HostedReviewForBranchArgs,
  type HostedReviewForBranchOutcome,
  type HostedReviewInfo
} from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { readWorktreeMetaForHost } from '../persistence/host-qualified-worktree-meta'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { getProjectHostedReviewGitOptions } from '../workspaces/execution-host/project-runtime-git-options'
import { guardWslUncPathAccess } from '../wsl/filesystem/wsl-unc-access-gate'
import { readHostedReviewForBranch } from './hosted-review'

// Only the host's branch lookup can select the review, provider account and CI project.
async function readMemberChecks(
  repoPath: string,
  review: HostedReviewInfo,
  options: ReturnType<typeof getProjectHostedReviewGitOptions>,
  userRefresh: boolean
): Promise<HostedReviewForBranchOutcome['taskFolderChecks']> {
  if (review.provider === 'github') {
    const { getPRChecks } = await import('../github/client/check/get-pr-checks')
    const checks = await getPRChecks(
      repoPath,
      review.number,
      review.headSha,
      review.githubRepository,
      { userRefresh, timed: !userRefresh },
      null,
      options
    )
    return { checks }
  }
  if (review.provider === 'gitlab') {
    if (!review.gitlabProject) {
      return null
    }
    const { getWorkItemDetails } = await import('../gitlab/work-items/work-item-details')
    const details = await getWorkItemDetails(
      repoPath,
      review.number,
      'mr',
      undefined,
      null,
      review.gitlabProject,
      options,
      { pipelineOnly: true }
    )
    if (!details || (review.headSha && details.headSha && details.headSha !== review.headSha)) {
      return null
    }
    return {
      pipeline: details.pipeline,
      checks: gitLabPipelineJobsToPRChecks(details.pipelineJobs ?? [])
    }
  }
  return undefined
}

/** A task member grants a branch read only. Never register its path for general repository operations. */
export async function readTaskFolderReview(
  store: RuntimeStore,
  worktreeId: string,
  args: Pick<
    HostedReviewForBranchArgs,
    | 'repoPath'
    | 'branch'
    | 'force'
    | 'userRefresh'
    | 'reportReadOutcome'
    | 'currentHeadOid'
    | 'taskFolderMemberId'
    | 'includeTaskFolderChecks'
  >
) {
  const meta = readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)
  const member = meta?.taskFolderMembers?.find(
    (entry) =>
      entry.kind === 'git' &&
      entry.sourcePath === args.repoPath &&
      (args.taskFolderMemberId === undefined || entry.memberId === args.taskFolderMemberId)
  )
  const owner = store.getRepoForHost?.(getRepoIdFromWorktreeId(worktreeId), LOCAL_EXECUTION_HOST_ID)
  if (!owner || !meta?.taskFolderRoot || !member) {
    throw new Error('Access denied: unknown task folder repository')
  }
  const repo = member.repoId
    ? store.getRepoForHost?.(member.repoId, LOCAL_EXECUTION_HOST_ID)
    : undefined
  if (member.repoId && repo?.path !== member.sourcePath) {
    throw new Error('Access denied: repository registration changed')
  }
  // Disk members share the workspace runtime, but never borrow the anchor's account.
  const localGitExecOptions = getProjectHostedReviewGitOptions(
    store,
    repo ?? { ...owner, path: member.sourcePath, ghAccount: undefined, codeCommit: undefined }
  )
  const saved = meta.workspaceGitReviews?.[memberReviewKey(member)]
  const linked =
    saved?.reviewBranch === canonicalHostedReviewBranchIdentity(args.branch)
      ? getLinkedReviewHints(saved)
      : undefined
  const expanded = !!(
    args.reportReadOutcome &&
    args.includeTaskFolderChecks &&
    args.taskFolderMemberId
  )
  const read = await guardWslUncPathAccess(
    member.sourcePath,
    () =>
      readHostedReviewForBranch({
        repoPath: member.sourcePath,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        branch: args.branch,
        currentHeadOid: args.currentHeadOid,
        ...linked,
        active: expanded,
        force: args.force === true,
        userRefresh: args.userRefresh === true,
        localGitExecOptions: { ...localGitExecOptions, admissionTier: 'status' }
      }),
    { wslDistro: localGitExecOptions.wslDistro }
  )
  const review = read.review
  if (review && expanded) {
    const taskFolderChecks = await guardWslUncPathAccess(
      member.sourcePath,
      () =>
        readMemberChecks(member.sourcePath, review, localGitExecOptions, args.userRefresh === true),
      { wslDistro: localGitExecOptions.wslDistro }
    ).catch(() => null)
    return { ...read, taskFolderChecks }
  }
  return hostedReviewForBranchReply(read, args.reportReadOutcome)
}
