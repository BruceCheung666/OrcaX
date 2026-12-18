import { getRepoExecutionHostId, type ExecutionHostId } from '../execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../file-access/cross-platform-path'
import type { Project, ProjectMember, ProjectUpdateArgs } from '../project/project-types'
import { isFolderRepo } from '../repository/repo-kind'
import type { Repo } from '../repository/repo-types'
import type { Worktree } from '../worktree/types'

export const WORKSPACE_RESOURCE_MODES = [
  'worktree',
  'existing-branch',
  'existing',
  'shared'
] as const

export type WorkspaceResourceChoice = {
  resourceId: string
  mode?: (typeof WORKSPACE_RESOURCE_MODES)[number]
  baseRef?: string
  branch?: string
  sparsePresetId?: string
}

export type WorkspaceTemplate = {
  name: string
  resources: WorkspaceResourceChoice[]
}

export function workspaceTemplateIssue(
  resources: ReadonlyMap<string, { sparsePresets?: readonly { id: string }[] }>,
  choices: readonly WorkspaceResourceChoice[]
): 'resource' | 'preset' | undefined {
  for (const { resourceId, sparsePresetId } of choices) {
    const member = resources.get(resourceId)
    if (!member) {
      return 'resource'
    }
    if (sparsePresetId && !member.sparsePresets?.some((preset) => preset.id === sparsePresetId)) {
      return 'preset'
    }
  }
  return undefined
}

export type WorkspaceNaming = {
  directory?: string
  branch?: string
}

export type WorkspaceNamePreview = {
  root: string
  directory: string
  taken: boolean
  branch?: string
  memberBranches?: { resourceId: string; branch: string }[]
}

export type WorkspacePlan = WorkspaceNaming & {
  projectId?: string
  /** Omitted keeps the project defaults, including loose files in imported folders. */
  resources?: WorkspaceResourceChoice[]
}

export type WorkspaceMember = {
  memberId: string
  mode?: 'worktree' | 'existing' | 'shared'
  displayName: string
  kind: 'git' | 'folder'
  sourcePath: string
  sparsePresetId?: string
  sparseDirectories?: string[]
  /** Host-resolved target retained while a folder chosen from disk remains mounted. */
  sharedFolderRoot?: string
  checkoutPath: string
  relativePath: string
  repoId?: string
  branch?: string
  baseRef?: string
  gitdirPath?: string
  gitMarkerInode?: string
  gitMarkerIdentityOrigin?: 'creation'
  branchCreatedByOrca?: boolean
  attachedDynamically?: boolean
}

export type WorkspaceFailure = WorkspaceResourceChoice & { message: string }

export type Workspace = {
  id: string
  projectId: string
  hostId: ExecutionHostId
  name: string
  root: string
  layout: 'managed' | 'in-place'
  status: 'ready' | 'archived' | 'degraded'
  members: readonly WorkspaceMember[]
  failures?: readonly WorkspaceFailure[]
}

export type ProjectResources = {
  projectId: string
  workspaceRoot?: string
  resources: ProjectMember[]
  templates: WorkspaceTemplate[]
}

export function hasWorkspaceGitMembers(
  row: Pick<Worktree, 'taskFolderRoot' | 'taskFolderMembers'> | null | undefined
): boolean {
  return Boolean(
    row?.taskFolderRoot && row.taskFolderMembers?.some((entry) => entry.kind === 'git')
  )
}

export function workspaceHasGit(
  repo: Repo,
  row: Pick<Worktree, 'workspaceId' | 'taskFolderRoot' | 'taskFolderMembers'> | null | undefined
): boolean {
  return (!row?.workspaceId && !isFolderRepo(repo)) || hasWorkspaceGitMembers(row)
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

export function projectMembershipUpdate(
  project: Project,
  host: Repo | undefined,
  members: ProjectMember[]
): ProjectUpdateArgs['updates'] {
  const detached =
    !project.isStandalone &&
    host &&
    (isFolderRepo(host)
      ? !members.some((entry) => entry.kind === 'git')
      : !members.some((entry) => entry.repoId === host.id))
  return {
    members,
    ...(detached ? { config: { ...project.config, workspaceMode: 'managed' as const } } : {})
  }
}

export function projectResources(
  project: Pick<Project, 'members' | 'isStandalone' | 'config'>,
  repo: Repo
): ProjectMember[] {
  const resources = project.members ?? []
  const matches = (resource: ProjectMember) =>
    resource.repoId === repo.id ||
    (resource.sourcePath &&
      normalizeRuntimePathForComparison(resource.sourcePath) ===
        normalizeRuntimePathForComparison(repo.path))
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

export type WorkspaceMemberChange = {
  workspaceId: string
  resourceId: string
  action: 'attach' | 'detach' | 'retry'
  // An omitted retry value keeps the failed plan. Null restores the workspace default.
  branch?: string | null
  baseRef?: string | null
  sparsePresetId?: string | null
  mode?: WorkspaceResourceChoice['mode']
}
