import type { ExecutionHostId } from '../execution-host/execution-host'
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
