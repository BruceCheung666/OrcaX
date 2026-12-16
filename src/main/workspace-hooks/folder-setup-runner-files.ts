import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  FOLDER_WORKSPACE_INSTANCE_SEPARATOR,
  isFolderWorkspaceInstanceId
} from '../../shared/worktree/id'
import { windowsFsPath } from '../wsl/filesystem/wsl-unc-drive-fs-path'

const FOLDER_RUNNER_DIR = '.orca'

// One directory per workspace, so removal deletes it without listing its siblings' runners.
function runnerDirName(worktreeId: string): string {
  // Git-backed managed workspaces have a path-based ID, with no folder instance suffix.
  if (worktreeId.startsWith('folder:') || !isFolderWorkspaceInstanceId(worktreeId)) {
    return `setup-runner-group-${createHash('sha256').update(worktreeId).digest('hex')}`
  }
  const separatorIdx = worktreeId.lastIndexOf(FOLDER_WORKSPACE_INSTANCE_SEPARATOR)
  const instance = worktreeId.slice(separatorIdx + FOLDER_WORKSPACE_INSTANCE_SEPARATOR.length)
  return `setup-runner-${instance}`
}

/** A fresh file per launch: workspaces share the folder, and bash/cmd re-read a runner by offset while it runs. */
export function newFolderSetupRunnerPath(
  folderPath: string,
  worktreeId: string,
  extension: 'sh' | 'cmd'
): string {
  return join(
    folderPath,
    FOLDER_RUNNER_DIR,
    runnerDirName(worktreeId),
    `${randomUUID()}.${extension}`
  )
}

export async function prepareFolderSetupRunnerDirectory(runnerDir: string): Promise<void> {
  const orcaDirFsPath = dirname(runnerDir)
  // A checkout can supply a symlink at either level. Never follow it to write a runner.
  for (const dir of [orcaDirFsPath, runnerDir]) {
    await mkdir(dir, { recursive: true })
    if (!(await lstat(dir)).isDirectory()) {
      throw new Error(`Expected a real setup directory at ${dir}`)
    }
  }
  await writeFile(join(orcaDirFsPath, '.gitignore'), 'setup-runner-*\n.gitignore\n', {
    flag: 'wx'
  }).catch(() => undefined)
}

/** Call after the workspace's processes stopped, so no running script loses its file. */
export async function removeFolderSetupRunnerFiles(
  folderPath: string,
  worktreeId: string
): Promise<void> {
  const dir = windowsFsPath(join(folderPath, FOLDER_RUNNER_DIR, runnerDirName(worktreeId)))
  if (!(await lstat(dirname(dir)).catch(() => null))?.isDirectory()) {
    return
  }
  await rm(dir, { recursive: true, force: true }).catch((error: unknown) => {
    console.warn(`[hooks] could not remove setup runners in ${dir}:`, error)
  })
}
