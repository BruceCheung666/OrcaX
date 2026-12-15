import { expect, it } from 'vitest'
import { workspaceGitMemberId } from '../../../../../../shared/workspace/workspace-git-member'
import {
  resolveWorktreeOperationRoute,
  resolveWorktreeOperationRouteForHost
} from '@/lib/workspace/ownership/worktree-operation-route'
import { workspaceGitMemberRow } from '@/lib/workspace/ownership/workspace-git-member-row'

it('refuses a stale Git target even if an identical checkout is still attached on another host', () => {
  const member = {
    memberId: 'api',
    displayName: 'API',
    mode: 'worktree' as const,
    kind: 'git' as const,
    sourcePath: '/source/api',
    checkoutPath: '/tasks/order/api',
    relativePath: 'api',
    gitMarkerInode: '5:31'
  }
  const local = {
    id: 'project::/tasks/order',
    repoId: 'project',
    workspaceId: 'order',
    taskFolderRoot: '/tasks/order',
    taskFolderMembers: [member],
    hostId: 'local' as const
  }
  const remote = { ...local, hostId: 'runtime:dev' as const }
  const state = { worktreesByRepo: { project: [local, remote] } }
  const id = workspaceGitMemberId(remote, member)
  expect(resolveWorktreeOperationRoute(state, id)).toEqual({
    executionHostId: 'runtime:dev',
    runtimeEnvironmentId: 'dev'
  })
  expect(resolveWorktreeOperationRouteForHost(state, id, 'local')).toBeNull()
  const view = workspaceGitMemberRow(state, id)
  expect(view?.path).toBe('/tasks/order/api')
  if (!view) {
    throw new Error('Member checkout missing')
  }
  const cached = { gitMemberViews: { [id]: view } }
  const replaced = { ...remote, taskFolderMembers: [{ ...member, gitMarkerInode: '5:32' }] }
  expect(
    workspaceGitMemberRow({ ...cached, worktreesByRepo: { project: [local, replaced] } }, id)
  ).toBeUndefined()
  expect(resolveWorktreeOperationRoute({ worktreesByRepo: { project: [local] } }, id)).toBeNull()
})
