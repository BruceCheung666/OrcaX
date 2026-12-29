import { getRepoExecutionHostId } from '../execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../file-access/cross-platform-path'
import type { Project, ProjectMember, ProjectUpdateArgs } from './project-types'
import { isFolderRepo } from '../repository/repo-kind'
import type { Repo } from '../repository/repo-types'
import type { Worktree } from '../worktree/types'
import type { Workspace, WorkspaceTemplate } from '../workspace/workspace'

export type ProjectResources = {
  projectId: string
  workspaceRoot?: string
  resources: ProjectMember[]
  templates: WorkspaceTemplate[]
}

export function registeredProjectResource(repo: Repo, standalone?: boolean): ProjectMember {
  return {
    id: standalone ? repo.id : `member_${repo.id}`,
    repoId: repo.id,
    kind: isFolderRepo(repo) ? 'folder' : 'git',
    displayName: repo.displayName,
    ...(repo.gitRemoteIdentity ? { gitRemoteIdentity: repo.gitRemoteIdentity } : {})
  }
}

function matchesProjectHost(member: ProjectMember, repo: Repo): boolean {
  return (
    member.repoId === repo.id ||
    Boolean(
      member.sourcePath &&
      normalizeRuntimePathForComparison(member.sourcePath) ===
        normalizeRuntimePathForComparison(repo.path)
    )
  )
}

function canDetachProjectMembers(project: Project): boolean {
  return Boolean(project.isStandalone || project.config?.workspaceMode === 'managed')
}

export function projectMemberRemovalGuard(
  project: Project,
  host: Repo,
  members: readonly ProjectMember[],
  member: ProjectMember
): 'anchor' | 'last' | null {
  if (canDetachProjectMembers(project)) {
    return null
  }
  if (matchesProjectHost(member, host)) {
    return 'anchor'
  }
  return members.length <= 1 ? 'last' : null
}

export function projectMembershipUpdate(
  project: Project,
  host: Repo | undefined,
  members: ProjectMember[]
): ProjectUpdateArgs['updates'] {
  if (host && !canDetachProjectMembers(project)) {
    const current = projectResources(project, host)
    const matches = (member: ProjectMember) => matchesProjectHost(member, host)
    if (current.some(matches) && !members.some(matches)) {
      throw new Error('The primary repository cannot be removed from this project.')
    }
    if (current.length && !members.length) {
      throw new Error('The last member cannot be removed from this project.')
    }
  }
  return { members }
}

export function projectResources(
  project: Pick<Project, 'members' | 'isStandalone' | 'config'>,
  repo: Repo
): ProjectMember[] {
  const resources = project.members ?? []
  const matches = (resource: ProjectMember) => matchesProjectHost(resource, repo)
  if (isFolderRepo(repo)) {
    return resources.filter((resource) => resource.kind !== 'folder' || !matches(resource))
  }
  if (
    project.isStandalone ||
    project.config?.workspaceMode === 'managed' ||
    resources.some(matches)
  ) {
    return resources
  }
  return [registeredProjectResource(repo), ...resources]
}

// Legacy profiles keep their session locator. The workspace identity survives checkout and branch changes.
export function workspaceOf(row: Worktree, repo: Repo, project: Project): Workspace {
  const member = projectResources(project, repo).find((entry) => entry.repoId === repo.id)
  return {
    id: row.workspaceId ?? row.taskFolderId ?? row.instanceId ?? row.id,
    projectId: row.projectId ?? project.id,
    hostId: row.hostId ?? getRepoExecutionHostId(repo),
    name: row.displayName,
    root: row.taskFolderRoot ?? row.path,
    layout: row.taskFolderRoot ? 'managed' : 'in-place',
    status: row.isArchived
      ? 'archived'
      : row.removalError || row.workspaceFailures?.length
        ? 'degraded'
        : 'ready',
    ...(row.workspaceFailures?.length ? { failures: row.workspaceFailures } : {}),
    members: row.taskFolderMembers ?? [
      {
        memberId: member?.id ?? repo.id,
        displayName: repo.displayName,
        kind: isFolderRepo(repo) ? 'folder' : 'git',
        sourcePath: repo.path,
        checkoutPath: row.path,
        relativePath: '.',
        mode: isFolderRepo(repo) ? 'shared' : row.isMainWorktree ? 'existing' : 'worktree',
        repoId: repo.id,
        ...(row.branch ? { branch: row.branch.replace(/^refs\/heads\//, '') } : {})
      }
    ]
  }
}
