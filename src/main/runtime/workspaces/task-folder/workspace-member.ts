import { getWorktreeNameGitPlatform } from '../../../workspaces/paths/worktree-name-sanitization'
import { computeValidatedBranchName } from '../../../workspaces/creation/worktree-branch-name'
import type { BranchPrefixSettings } from '#shared/git/branches/branch-prefix'
import { resolveLocalGitUsernameDetailed } from '../../../git/repositories/git-username'
import fs from 'node:fs/promises'
import path from 'node:path'
import type { WorkspaceMember } from '#shared/workspace/workspace'
import type { ResolvedWorkspaceResource } from './workspace-plan'
import { addTaskFolderGitMember } from './add-task-folder-git-member'
import {
  rollbackTaskFolderItems,
  runTaskFolderGit,
  type TaskFolderRollbackItem
} from './task-folder-git'
import { copyCompanionIncludedFiles } from './task-folder-include-copy'
import {
  assertPathContainedWithoutIntermediateSymlinks,
  isCanonicalPathContained,
  type TaskFolderRootIdentity,
  verifyTaskFolderRootIdentity
} from './task-folder-symlink'

async function reserveMount(root: TaskFolderRootIdentity, relativePath: string): Promise<string> {
  const segments = relativePath.split('/')
  if (
    segments.some(
      (part) =>
        !part ||
        part === '.' ||
        part === '..' ||
        /^(?:\.git|\.orca-task-folder\.json)[ .]*$/i.test(part) ||
        /[\\:<>?"|*]/.test(part) ||
        part.includes('\0') ||
        /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part) ||
        /[. ]$/.test(part)
    )
  ) {
    throw new Error(`Invalid workspace resource path: ${relativePath}`)
  }
  if (!(await verifyTaskFolderRootIdentity(root))) {
    throw new Error('Workspace directory changed')
  }
  let parent = root.rootPath
  for (const segment of segments.slice(0, -1)) {
    parent = path.join(parent, segment)
    if (!(await verifyTaskFolderRootIdentity(root))) {
      throw new Error('Workspace directory changed')
    }
    try {
      await fs.mkdir(parent)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
        throw error
      }
    }
    if (!(await fs.lstat(parent)).isDirectory()) {
      throw new Error('Workspace resource path is not a directory')
    }
  }
  const target = path.join(root.rootPath, ...segments)
  if (!(await assertPathContainedWithoutIntermediateSymlinks(root, target))) {
    throw new Error('Invalid workspace resource directory')
  }
  const existing = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') {
      throw error
    }
    return null
  })
  if (existing) {
    throw new Error(`Workspace resource already exists: ${relativePath}`)
  }
  return target
}

async function existingGitCheckout(sourcePath: string) {
  const marker = await fs.lstat(path.join(sourcePath, '.git'))
  if ((!marker.isDirectory() && !marker.isFile()) || !(await fs.lstat(sourcePath)).isDirectory()) {
    throw new Error('An existing checkout must be a Git working directory')
  }
  const gitdirPath = path.resolve(
    sourcePath,
    await runTaskFolderGit(sourcePath, ['rev-parse', '--git-dir'])
  )
  return {
    gitdirPath,
    gitMarkerInode: `${marker.dev}:${marker.ino}`
  }
}

export async function provisionWorkspaceMember(args: {
  root: TaskFolderRootIdentity
  resource: ResolvedWorkspaceResource
  relativePath: string
  branchName: string
  prefixSettings?: BranchPrefixSettings
  baseBranch?: string
  refreshRemoteBase?: boolean
  onWarning?: (warning: string) => void
}): Promise<{ member: WorkspaceMember; rollback: TaskFolderRollbackItem }> {
  const { resource, relativePath } = args
  const { sourcePath, memberId, displayName, kind, baseRef } = resource
  const checkoutPath = await reserveMount(args.root, relativePath)
  const common = {
    memberId,
    displayName,
    sourcePath,
    relativePath,
    ...(resource.repoId ? { repoId: resource.repoId } : {})
  }
  if (kind === 'folder' || resource.mode === 'existing') {
    if (!(await fs.stat(sourcePath)).isDirectory()) {
      throw new Error('Resource source is not a directory')
    }
    const source = await fs.realpath(sourcePath)
    if (
      isCanonicalPathContained(args.root.canonicalRoot, source) ||
      isCanonicalPathContained(source, args.root.canonicalRoot)
    ) {
      throw new Error('A shared resource and its workspace cannot contain each other')
    }
    const identity = kind === 'git' ? await existingGitCheckout(sourcePath) : undefined
    await fs.symlink(sourcePath, checkoutPath, process.platform === 'win32' ? 'junction' : 'dir')
    return {
      member:
        kind === 'folder'
          ? {
              ...common,
              kind,
              checkoutPath,
              mode: 'shared',
              ...(!resource.repoId ? { sharedFolderRoot: source } : {})
            }
          : { ...common, ...identity, kind, checkoutPath: sourcePath, mode: 'existing' },
      rollback: { kind: 'folder', sourcePath, checkoutPath }
    }
  }
  const prefix = args.prefixSettings
  const branchName =
    resource.branch ??
    (prefix
      ? computeValidatedBranchName(
          args.branchName,
          prefix,
          prefix.branchPrefix === 'git-username'
            ? (await resolveLocalGitUsernameDetailed(sourcePath)).username
            : null,
          getWorktreeNameGitPlatform(sourcePath, {})
        )
      : args.branchName)
  const {
    branch,
    baseRef: creationBase,
    rollback
  } = await addTaskFolderGitMember({
    repoPath: sourcePath,
    checkoutExistingBranch: resource.mode === 'existing-branch',
    memberDisplayName: displayName,
    memberOverrideBase: baseRef,
    memberDefaultBase: resource.defaultBaseBranch,
    memberDefaultRemote: resource.defaultRemote,
    requestedBaseBranch: args.baseBranch,
    refreshRemoteBase: args.refreshRemoteBase,
    onWarning: args.onWarning,
    checkoutPath,
    sparseDirectories: resource.sparseDirectories,
    branchName
  })
  try {
    await copyCompanionIncludedFiles(sourcePath, checkoutPath, resource.worktreeSharedPaths)
    const gitdirPath = path.resolve(
      checkoutPath,
      await runTaskFolderGit(checkoutPath, ['rev-parse', '--git-dir'])
    )
    const marker = await fs.lstat(path.join(checkoutPath, '.git'))
    if (!marker.isFile()) {
      throw new Error('Missing workspace checkout marker')
    }
    return {
      member: {
        ...common,
        kind,
        mode: 'worktree',
        checkoutPath,
        branch,
        ...(resource.sparseDirectories
          ? {
              sparsePresetId: resource.sparsePresetId,
              sparseDirectories: resource.sparseDirectories
            }
          : {}),
        ...(creationBase ? { baseRef: creationBase } : {}),
        gitdirPath,
        gitMarkerInode: `${marker.dev}:${marker.ino}`,
        gitMarkerIdentityOrigin: 'creation',
        branchCreatedByOrca:
          resource.mode !== 'existing-branch' && rollback.createdBranch !== undefined
      },
      rollback
    }
  } catch (error) {
    await rollbackTaskFolderItems([rollback], args.root.rootPath)
    throw error
  }
}
