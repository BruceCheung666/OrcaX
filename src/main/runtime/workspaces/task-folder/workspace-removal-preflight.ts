import path from 'node:path'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import { assertRealTaskFolderRoot, readPendingManifestState } from './task-folder-symlink'
import { isTaskFolderGitDirty } from './task-folder-git'
export async function assertCompanionMembersCleanForRemoval(args: {
  members: readonly TaskFolderMemberCheckout[]
  anchorCheckoutPath: string
  force?: boolean
}): Promise<void> {
  if (args.force) {
    return
  }
  const normalizedAnchor = args.anchorCheckoutPath ? path.resolve(args.anchorCheckoutPath) : null
  const dirtyMembers: string[] = []
  const unreadableMembers: string[] = []
  for (const member of args.members) {
    if (
      member.kind !== 'git' ||
      member.mode === 'existing' ||
      (normalizedAnchor !== null && path.resolve(member.checkoutPath) === normalizedAnchor)
    ) {
      continue
    }
    try {
      const dirty = await isTaskFolderGitDirty(member.checkoutPath)
      if (dirty) {
        dirtyMembers.push(member.displayName)
      }
    } catch {
      unreadableMembers.push(member.displayName)
    }
  }
  if (dirtyMembers.length > 0) {
    throw new Error(
      `Companion repositories have uncommitted changes: ${dirtyMembers.join(', ')}. Commit or stash changes, or force-remove the workspace.`
    )
  }
  if (unreadableMembers.length > 0) {
    throw new Error(
      `Could not verify git status for companion repositories: ${unreadableMembers.join(', ')}. Check repository health or force-remove the workspace.`
    )
  }
}

export async function assertWorkspaceRootForRemoval(meta: WorktreeMeta): Promise<void> {
  if (!meta.workspaceId) {
    return
  }
  if (!meta.taskFolderRoot || !meta.taskFolderMembers) {
    throw new Error('Workspace metadata is incomplete')
  }
  const root = await assertRealTaskFolderRoot(meta.taskFolderRoot)
  const state =
    root && (await readPendingManifestState(path.join(root.rootPath, '.orca-task-folder.json')))
  if (state?.workspaceId !== meta.workspaceId) {
    throw new Error('Workspace directory is missing or has been replaced. No files were removed.')
  }
}
