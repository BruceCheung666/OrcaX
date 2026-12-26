import type { BranchPrefixSettings } from '../../../../shared/git/branches/branch-prefix'
import type { WorkspaceFailure } from '../../../../shared/workspace/workspace'
import path from 'node:path'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { getWorktreePathSettings } from '../../../ipc/worktrees/paths/worktree-logic'
import {
  managedWorkspaceRoot,
  defaultWorkspaceNames,
  resolveManagedDirectory
} from '../creation/managed-workspace-directory'
import type { ManagedWorkspacePlan } from './workspace-plan'
import { materializePlainFolderTaskFolder } from './plain-folder-task-folder'
import { cleanupCompanionMembersForWorktree } from './project-worktree-companion-cleanup'

type WorktreePathSettingsInput = Parameters<typeof getWorktreePathSettings>[1] & {
  refreshLocalBaseRefOnWorktreeCreate?: boolean
  branchPrefix?: string
  branchPrefixCustom?: string
}

export async function resolvePlainFolderTaskRootPath(args: {
  repo: Repo
  settings: WorktreePathSettingsInput
  requestedName?: string
  directory?: string
  fallbackId: string
  isReserved?: (path: string) => boolean
}): Promise<{ taskRootPath: string; branchName: string }> {
  const shortId = args.fallbackId.replaceAll(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'task'
  const names = defaultWorkspaceNames(args.requestedName ?? '', `workspace-${shortId}`)
  const { root, suffix } = await resolveManagedDirectory({
    parent: managedWorkspaceRoot(args.repo, args.settings),
    preferred: names.directory,
    exact: args.directory,
    isReserved: args.isReserved
  })
  return { taskRootPath: root, branchName: names.branch + suffix }
}

export async function materializeManagedWorkspace(args: {
  plan?: ManagedWorkspacePlan
  repo: Repo
  settings: WorktreePathSettingsInput
  requestedName?: string
  baseBranch?: string
  branchNameOverride?: string
  fallbackId: string
  isReserved?: (path: string) => boolean
}): Promise<{
  taskFolderId: string
  staleBaseWarning?: string
  workspaceBranch?: string
  workspaceBranchPrefix?: BranchPrefixSettings
  failures?: WorkspaceFailure[]
  taskFolderRoot: string
  members: TaskFolderMemberCheckout[]
} | null> {
  const plan = args.plan
  if (!plan) {
    return null
  }
  const { taskRootPath, branchName } = await resolvePlainFolderTaskRootPath({
    repo: args.repo,
    settings: args.settings,
    requestedName: args.requestedName,
    directory: plan.directory,
    fallbackId: args.fallbackId,
    isReserved: args.isReserved
  })
  const override = plan.branch ?? args.branchNameOverride
  return materializePlainFolderTaskFolder({
    plan,
    taskRootPath,
    branchName: override ?? branchName,
    prefixSettings:
      !override &&
      (args.settings.branchPrefix === 'custom' || args.settings.branchPrefix === 'git-username')
        ? {
            branchPrefix: args.settings.branchPrefix,
            branchPrefixCustom: args.settings.branchPrefixCustom
          }
        : undefined,
    baseBranch: plan.folderRoot ? args.baseBranch : undefined,
    refreshRemoteBase: args.settings.refreshLocalBaseRefOnWorktreeCreate,
    workspaceId: args.fallbackId
  })
}

export function taskFolderMetaFields(
  materialized: {
    taskFolderId: string
    workspaceBranch?: string
    workspaceBranchPrefix?: BranchPrefixSettings
    failures?: WorkspaceFailure[]
    taskFolderRoot: string
    members: TaskFolderMemberCheckout[]
  } | null,
  preferredDisplayName?: string
): Partial<{
  workspaceId: string
  workspaceBranch: string
  workspaceBranchPrefix: BranchPrefixSettings
  workspaceFailures: WorkspaceFailure[]
  taskFolderId: string
  taskFolderRoot: string
  taskFolderMembers: TaskFolderMemberCheckout[]
  displayName: string
}> {
  const displayName =
    preferredDisplayName || (materialized ? path.basename(materialized.taskFolderRoot) : '')
  return {
    ...(preferredDisplayName !== undefined ? { displayName } : {}),
    ...(materialized
      ? {
          workspaceId: materialized.taskFolderId,
          workspaceBranch: materialized.workspaceBranch,
          ...(materialized.workspaceBranchPrefix
            ? { workspaceBranchPrefix: materialized.workspaceBranchPrefix }
            : {}),
          ...(materialized.failures ? { workspaceFailures: materialized.failures } : {}),
          taskFolderId: materialized.taskFolderId,
          taskFolderRoot: materialized.taskFolderRoot,
          taskFolderMembers: materialized.members
        }
      : {})
  }
}

/** Runs `persist` and rolls back a materialized plain-folder TaskFolder if persistence throws. */
export async function persistWithTaskFolderRollback<T>(
  materialized: { taskFolderRoot: string; members: TaskFolderMemberCheckout[] } | null,
  persist: () => T | Promise<T>
): Promise<T> {
  try {
    return await persist()
  } catch (error) {
    if (materialized) {
      await cleanupCompanionMembersForWorktree({
        taskFolderRoot: materialized.taskFolderRoot,
        members: materialized.members,
        anchorCheckoutPath: '',
        force: true,
        forceBranchDelete: true,
        deleteBranch: true
      }).catch(() => undefined)
    }
    throw error
  }
}
