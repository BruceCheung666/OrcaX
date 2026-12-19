import { memberReviewKey } from './workspace-git-review'
import { canonicalHostedReviewBranchIdentity } from '../worktree/hosted-review/hosted-review-links'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseRoutableExecutionHostId,
  type ExecutionHostId
} from '../execution-host/execution-host'
import { composeWorktreeId, getRepoIdFromWorktreeId, splitWorktreeId } from '../worktree/id'
import type { Worktree } from '../worktree/types'
import type { WorkspaceMember } from './workspace'

// A Git target lives inside its workspace. It never gets a sidebar row or an independent lifecycle.
const PREFIX = 'git-member:'

type WorkspaceOwner = Pick<
  Worktree,
  | 'id'
  | 'hostId'
  | 'taskFolderId'
  | 'taskFolderRoot'
  | 'taskFolderMembers'
  | 'workspaceGitReviews'
  | 'workspaceId'
  | 'runtimeOwnerEnvironmentId'
  | 'removing'
>

export function isWorkspaceGitMemberId(id: string | undefined | null): boolean {
  return id?.startsWith(PREFIX) === true
}

export function workspaceGitMemberId(owner: WorkspaceOwner, member: WorkspaceMember): string {
  const identity = [
    owner.hostId ?? LOCAL_EXECUTION_HOST_ID,
    owner.id,
    owner.workspaceId ?? owner.taskFolderId ?? owner.taskFolderRoot,
    member.memberId,
    member.gitMarkerInode ?? member.gitdirPath ?? member.sourcePath
  ]
  return composeWorktreeId(
    PREFIX + encodeURIComponent(JSON.stringify(identity)),
    member.checkoutPath
  )
}

export function parseWorkspaceGitMemberId(
  id: string
): { parentId: string; hostId: ExecutionHostId } | null {
  if (!isWorkspaceGitMemberId(id)) {
    return null
  }
  const parts = splitWorktreeId(id)
  if (!parts?.worktreePath) {
    return null
  }
  try {
    const identity: unknown = JSON.parse(decodeURIComponent(parts.repoId.slice(PREFIX.length)))
    if (
      !Array.isArray(identity) ||
      identity.length !== 5 ||
      !identity.every((value) => typeof value === 'string' && value.length > 0)
    ) {
      return null
    }
    const host = parseRoutableExecutionHostId(identity[0])
    const parentId: string = identity[1]
    if (
      !host ||
      host.kind === 'ssh' ||
      isWorkspaceGitMemberId(parentId) ||
      !splitWorktreeId(parentId)
    ) {
      return null
    }
    return { parentId, hostId: host.id }
  } catch {
    return null
  }
}

export function findWorkspaceGitMember(
  owner: WorkspaceOwner,
  id: string
): WorkspaceMember | undefined {
  if (!owner.taskFolderRoot || owner.removing) {
    return
  }
  const matches = owner.taskFolderMembers?.filter(
    (member) =>
      member.kind === 'git' &&
      member.mode !== 'shared' &&
      workspaceGitMemberId(owner, member) === id
  )
  return matches?.length === 1 ? matches[0] : undefined
}

// Older workspaces recorded the typed short name, or nothing for project defaults.
export function needsMemberCreationBaseLookup(member: WorkspaceMember): boolean {
  return (
    member.kind === 'git' &&
    member.mode !== 'existing' &&
    member.mode !== 'shared' &&
    member.branchCreatedByOrca === true &&
    !!member.branch &&
    !member.baseRef?.startsWith('refs/')
  )
}

export function projectWorkspaceGitMember(
  owner: WorkspaceOwner,
  member: WorkspaceMember,
  live?: Pick<Worktree, 'branch' | 'head'>
): Worktree {
  const id = workspaceGitMemberId(owner, member)
  const review = owner.workspaceGitReviews?.[memberReviewKey(member)]
  const comments = review?.diffComments
  const linked =
    live && review?.reviewBranch === canonicalHostedReviewBranchIdentity(live.branch)
      ? review
      : undefined
  return {
    id,
    instanceId: id,
    repoId: member.repoId ?? getRepoIdFromWorktreeId(id),
    hostId: owner.hostId ?? LOCAL_EXECUTION_HOST_ID,
    runtimeOwnerEnvironmentId: owner.runtimeOwnerEnvironmentId,
    path: member.checkoutPath,
    ...(member.sparseDirectories
      ? {
          isSparse: true,
          sparseDirectories: member.sparseDirectories,
          sparsePresetId: member.sparsePresetId,
          sparseBaseRef: member.baseRef
        }
      : {}),
    displayName: member.displayName,
    branch: live?.branch ?? (member.branch ? `refs/heads/${member.branch}` : ''),
    head: live?.head ?? '',
    baseRef: review?.baseRef === null ? undefined : (review?.baseRef ?? member.baseRef),
    diffComments: comments?.some((note) => note.worktreeId !== id)
      ? comments.map((note) => ({ ...note, worktreeId: id }))
      : comments,
    pushTarget: linked?.pushTarget,
    suppressedGitHubPR: linked?.suppressedGitHubPR,
    linkedGitLabMR: linked?.linkedGitLabMR,
    linkedBitbucketPR: linked?.linkedBitbucketPR,
    linkedAzureDevOpsPR: linked?.linkedAzureDevOpsPR,
    linkedGiteaPR: linked?.linkedGiteaPR,
    linkedCodeCommitPR: linked?.linkedCodeCommitPR,
    isBare: false,
    isMainWorktree: member.mode === 'existing',
    comment: '',
    linkedIssue: null,
    linkedPR: linked?.linkedPR ?? null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}
