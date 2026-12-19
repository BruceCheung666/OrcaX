import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import type { ProjectMember } from '../../../../shared/project/project-types'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'
import {
  projectResources,
  type WorkspaceNaming,
  type WorkspaceResourceChoice
} from '../../../../shared/workspace/workspace'
import {
  isWorkspaceDirectoryName,
  validWorkspaceBranch
} from '../../../../shared/workspace/naming/workspace-directory'
import type { CreateWorktreeArgs } from '../../../../shared/worktree/create-types'
import type { Store } from '../../../persistence/loading-store/store'
import { assertWslMoveRepoWritable } from '../../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import { memberWorktreeFiles, selectTaskMembers } from './select-task-members'

export type WorkspacePlanStore = Pick<Store, 'getRepo'> &
  Partial<Pick<Store, 'getProjects' | 'getProjectHostSetups' | 'getRepos'>>

export type ResolvedWorkspaceResource = {
  memberId: string
  displayName: string
  kind: 'git' | 'folder'
  sourcePath: string
  repoId?: string
  defaultRemote?: string
  defaultBaseBranch?: string
  segment: string
  mode?: WorkspaceResourceChoice['mode']
  branch?: string
  baseRef?: string
  relativePath?: string
  worktreeSharedPaths?: string[]
  sparsePresetId?: string
  sparseDirectories?: string[]
}

export type ManagedWorkspacePlan = WorkspaceNaming & {
  projectId: string
  resources: ResolvedWorkspaceResource[]
  folderRoot?: string
  allowPartial?: boolean
  inheritLooseFiles?: boolean
}

function segmentFor(name: string, index: number): string {
  const cleaned = name
    .trim()
    .replaceAll(/[\\/]+/g, '-')
    .replaceAll(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^\.+/, '')
    .replace(/^-+|-+$/g, '')
    .replace(/\.+$/, '')
  return !cleaned || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(cleaned)
    ? `member-${index + 1}`
    : cleaned
}

export function resolveResources(
  store: WorkspacePlanStore,
  repo: Repo,
  resources: readonly ProjectMember[],
  choices?: ReadonlyMap<string, WorkspaceResourceChoice>
): ResolvedWorkspaceResource[] {
  const host = getRepoExecutionHostId(repo)
  const repos = store.getRepos?.()
  const used = new Set<string>()
  const seen = new Set<string>()
  const sources = new Set<string>()
  return resources.map((resource, index) => {
    const linked = resource.repoId
      ? resource.repoId === repo.id
        ? repo
        : (repos?.find(
            (entry) => entry.id === resource.repoId && getRepoExecutionHostId(entry) === host
          ) ?? store.getRepo(resource.repoId))
      : undefined
    if (resource.repoId && !linked) {
      throw new Error(
        `Project member "${resource.displayName}" (${resource.repoId}) is not registered on this host`
      )
    }
    if (linked && getRepoExecutionHostId(linked) !== host) {
      throw new Error(
        `Project member "${resource.displayName}" belongs to a different host than "${repo.displayName}"`
      )
    }
    if (linked?.workspaceProjectId) {
      throw new Error('Workspace storage cannot be used as a project resource.')
    }
    if (linked && isFolderRepo(linked) !== (resource.kind === 'folder')) {
      throw new Error(`Project resource type changed: ${resource.displayName}`)
    }
    if (linked && linked !== repo) {
      assertWslMoveRepoWritable(store, linked)
    }
    if (!linked && resource.sourcePath && resource.sourceHostId !== host) {
      throw new Error(
        `Project member "${resource.displayName}" is a disk path not bound to this host`
      )
    }
    const sourcePath = linked?.path ?? resource.sourcePath
    if (!sourcePath) {
      throw new Error(`Project member "${resource.displayName}" could not be resolved on this host`)
    }
    if (seen.has(resource.id)) {
      throw new Error('Duplicate project resource ID')
    }
    const key = normalizeRuntimePathForComparison(sourcePath)
    if (sources.has(key)) {
      throw new Error(`Duplicate project resource directory: ${resource.displayName}`)
    }
    sources.add(key)
    seen.add(resource.id)
    const base = segmentFor(resource.displayName, index)
    let segment = base
    let suffix = 2
    while (used.has(segment.toLowerCase())) {
      segment = `${base}-${suffix++}`
    }
    used.add(segment.toLowerCase())
    return {
      memberId: resource.id,
      displayName: resource.displayName,
      kind: resource.kind,
      sourcePath,
      segment,
      ...(resource.repoId ? { repoId: resource.repoId } : {}),
      ...(resource.relativePath ? { relativePath: resource.relativePath } : {}),
      ...(resource.defaultRemote ? { defaultRemote: resource.defaultRemote } : {}),
      ...memberWorktreeFiles(resource, choices?.get(resource.id)),
      defaultBaseBranch: resource.defaultBaseBranch ?? linked?.worktreeBaseRef
    }
  })
}

type Request = Pick<
  CreateWorktreeArgs,
  | 'workspacePlan'
  | 'selectedGitMemberIds'
  | 'memberBaseBranches'
  | 'branchIntent'
  | 'sparseCheckout'
  | 'pushTarget'
  | 'baseBranch'
>

export function resolveManagedWorkspacePlan(
  store: WorkspacePlanStore,
  repo: Repo,
  request: Request
): ManagedWorkspacePlan | undefined {
  const { workspacePlan, selectedGitMemberIds } = request
  const requested =
    workspacePlan !== undefined || selectedGitMemberIds !== undefined || !!repo.workspaceProjectId
  const host = getRepoExecutionHostId(repo)
  if (host !== LOCAL_EXECUTION_HOST_ID) {
    if (requested) {
      throw new Error('Create the workspace on the host that owns its resources.')
    }
    return
  }
  const setup = store
    .getProjectHostSetups?.()
    .find((entry) => entry.repoId === repo.id && (!entry.hostId || entry.hostId === host))
  const project = setup && store.getProjects?.().find((entry) => entry.id === setup.projectId)
  if (!project || (workspacePlan?.projectId && project.id !== workspacePlan.projectId)) {
    if (requested) {
      throw new Error('The selected project is no longer available on this host.')
    }
    return
  }
  const managed = project.isStandalone || project.config?.workspaceMode === 'managed'
  const explicit = requested || managed
  const folder = isFolderRepo(repo)
  if (!explicit && !project.members?.length) {
    return
  }
  const resources = projectResources(project, repo)
  if (!explicit && (folder ? !resources.some((r) => r.kind === 'git') : resources.length < 2)) {
    return
  }
  // Checkout-specific requests still use the existing Git workflow.
  if (
    !folder &&
    (request.sparseCheckout ||
      request.pushTarget ||
      request.branchIntent?.startsWith('open-existing'))
  ) {
    if (explicit) {
      throw new Error('Choose a new branch without sparse checkout to select workspace resources.')
    }
    return
  }

  if (
    workspacePlan?.directory !== undefined &&
    !isWorkspaceDirectoryName(workspacePlan.directory)
  ) {
    throw new Error('Choose a single valid directory name without path separators.')
  }
  const branch = workspacePlan?.branch === undefined ? undefined : gitRef(workspacePlan.branch)
  if (branch && !validWorkspaceBranch(branch)) {
    throw new Error('Invalid default branch name.')
  }
  const choices = new Map<string, WorkspaceResourceChoice>()
  const selection = workspacePlan?.resources
  if (
    workspacePlan &&
    (selectedGitMemberIds !== undefined ||
      (selection === undefined && !branch && !workspacePlan.directory))
  ) {
    throw new Error('Invalid workspace resource selection')
  }
  if (selection !== undefined) {
    if (!Array.isArray(selection) || selection.length > 128) {
      throw new Error('Invalid workspace resource selection')
    }
    for (const choice of selection) {
      if (!choice?.resourceId || choices.has(choice.resourceId)) {
        throw new Error('Duplicate or missing workspace resource ID')
      }
      choices.set(choice.resourceId, choice)
    }
  }
  const selected = selection
    ? resources.filter((resource) => choices.has(resource.id))
    : selectTaskMembers(resources, selectedGitMemberIds)
  if (selection && selected.length !== choices.size) {
    throw new Error(
      'The project resources changed. Reopen the workspace and select resources again.'
    )
  }
  const resolved = resolveResources(store, repo, selected, choices)
  for (const resource of resolved) {
    const choice = choices.get(resource.memberId)
    const original =
      resource.repoId === repo.id ||
      normalizeRuntimePathForComparison(resource.sourcePath) ===
        normalizeRuntimePathForComparison(repo.path)
    const base = choice?.baseRef ?? request.memberBaseBranches?.[resource.memberId]
    if (
      choice?.mode &&
      (resource.kind === 'folder'
        ? choice.mode !== 'shared'
        : !['worktree', 'existing-branch', 'existing'].includes(choice.mode))
    ) {
      throw new Error('Invalid workspace resource mode')
    }
    resource.mode = choice?.mode ?? (resource.kind === 'git' ? 'worktree' : 'shared')
    if (resource.mode === 'existing' && !resource.repoId) {
      throw new Error('Only registered repositories can use their existing checkout')
    }
    if (resource.mode === 'existing' || resource.mode === 'shared') {
      if (base || choice?.branch) {
        throw new Error('Shared resources cannot have branch overrides')
      }
      continue
    }
    if (choice?.branch !== undefined) {
      resource.branch = gitRef(choice.branch)
      if (!validWorkspaceBranch(resource.branch)) {
        throw new Error(`Invalid branch for ${resource.displayName}.`)
      }
    }
    if (resource.mode === 'existing-branch') {
      if (!resource.branch || base !== undefined) {
        throw new Error(`Choose an existing branch without a base for ${resource.displayName}.`)
      }
      continue
    }
    if (base !== undefined) {
      resource.baseRef = gitRef(base)
    } else if (original && request.baseBranch) {
      resource.baseRef = request.baseBranch
    }
  }
  return {
    projectId: project.id,
    ...(workspacePlan?.directory ? { directory: workspacePlan.directory } : {}),
    ...(branch ? { branch } : {}),
    resources: resolved,
    allowPartial: !!selection || !!managed || !folder,
    inheritLooseFiles: !selection && !managed,
    ...(folder && !managed ? { folderRoot: repo.path } : {})
  }
}

function gitRef(value: string): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 256 ||
    value.trim().startsWith('-') ||
    value.includes('\0')
  ) {
    throw new Error('Invalid workspace branch or base ref')
  }
  return value.trim()
}
