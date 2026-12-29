import path from 'node:path'
import type { WorktreeMeta } from '#shared/worktree/meta-types'
import { assertRealTaskFolderRoot, readPendingManifestState } from './task-folder-symlink'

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
