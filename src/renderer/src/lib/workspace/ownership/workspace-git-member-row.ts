import { onPairedWebClientHost } from '../../../app-shell/platform/paired-web-client-host'
import type {
  WorktreeOperationRouteState,
  WorktreeOperationRouteResolution
} from './worktree-operation-route'
import { routeForOwner } from './worktree-owner-route'
import {
  findWorkspaceGitMember,
  parseWorkspaceGitMemberId,
  projectWorkspaceGitMember
} from '../../../../../shared/workspace/workspace-git-member'
import type { Worktree } from '../../../../../shared/worktree/types'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { findIndexedWorktreeOwnerForHost } from './worktree-runtime-owner-index'

type Owner = Pick<
  Worktree,
  | 'id'
  | 'repoId'
  | 'hostId'
  | 'runtimeOwnerEnvironmentId'
  | 'taskFolderId'
  | 'taskFolderRoot'
  | 'taskFolderMembers'
  | 'workspaceGitReviews'
  | 'workspaceId'
  | 'removing'
>
type MemberRows = {
  worktreesByRepo?: Record<string, readonly Owner[]>
  gitMemberViews?: Record<string, Pick<Worktree, 'branch' | 'head'>>
}

type ProjectedMember = { row: Worktree; live?: Pick<Worktree, 'head' | 'branch'> }
const projected = new WeakMap<Owner, Map<string, ProjectedMember>>()

export function workspaceGitMemberRow(
  state: MemberRows,
  id: string,
  hostId?: ExecutionHostId
): Worktree | undefined {
  const ref = parseWorkspaceGitMemberId(id)
  if (!ref || (hostId && ref.hostId !== hostId)) {
    return
  }
  const parent = findIndexedWorktreeOwnerForHost(
    selectWorktreesByRepo(state),
    ref.parentId,
    ref.hostId
  )
  if (!parent) {
    return
  }
  const cached = projected.get(parent)
  const entry = cached?.get(id)
  const live = state.gitMemberViews?.[id]
  if (entry && entry.live === live) {
    return entry.row
  }
  const member = findWorkspaceGitMember(parent, id)
  if (!member) {
    return
  }
  const row = projectWorkspaceGitMember(parent, member, live)
  projected.set(parent, (cached ?? new Map()).set(id, { row, live }))
  return row
}

export function memberRoute(
  state: WorktreeOperationRouteState,
  id: string,
  hostId?: ExecutionHostId
): WorktreeOperationRouteResolution {
  const member = workspaceGitMemberRow(state, id, hostId)
  const route = member && routeForOwner(member)
  return route
    ? { kind: 'resolved', route: onPairedWebClientHost(state, route) }
    : { kind: 'missing' }
}
