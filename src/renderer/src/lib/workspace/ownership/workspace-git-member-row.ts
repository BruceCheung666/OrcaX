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
} from '#shared/workspace/workspace-git-member'
import type { Worktree } from '#shared/worktree/types'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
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
type MemberView = Pick<Worktree, 'branch' | 'head'>
type MemberRows = {
  worktreesByRepo?: Record<string, readonly Owner[]>
  gitMemberViews?: Record<string, MemberView>
}

// Owner selectors omit gitMemberViews and must not evict the panel's live snapshot (React #185).
type MemberProjections = { base?: Worktree; byView: WeakMap<MemberView, Worktree> }
const projected = new WeakMap<Owner, Map<string, MemberProjections>>()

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
  const byId = projected.get(parent)
  let rows = byId?.get(id)
  const live = state.gitMemberViews?.[id]
  const cached = live ? rows?.byView.get(live) : rows?.base
  if (cached) {
    return cached
  }
  const member = findWorkspaceGitMember(parent, id)
  if (!member) {
    return
  }
  const row = projectWorkspaceGitMember(parent, member, live)
  if (!rows) {
    rows = { byView: new WeakMap() }
    projected.set(parent, (byId ?? new Map()).set(id, rows))
  }
  if (live) {
    rows.byView.set(live, row)
  } else {
    rows.base = row
  }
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
