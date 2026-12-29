import { memberReviewKey } from '#shared/workspace/workspace-git-review'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { withWorkspaceMutation } from './workspace-mutation'
import { runWithGitWorktreeOperationLock } from '#shared/git/worktrees/git-worktree-operation-lock'
import { pushFoundCompanionMember } from './task-folder-member-push'
import { collectMultiRepoWorkspaceStatus } from '../source-control/multi-repo-status-aggregator'
import type { GitPushLease, GitPushTarget } from '../../../../shared/worktree/types'
import fs from 'node:fs/promises'
import path from 'node:path'
import { assertMemberIdentity, prepareReviewedCommit } from './reviewed-member-action'
import { gitReportedPath, literalPathspec } from '../../../git/source-control/git-pathspec'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { readWorktreeMetaForHost } from '../../../persistence/host-qualified-worktree-meta'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import { sliceAtCodeUnitLimit } from '../../../../shared/text/surrogate-safe-text-slice'
import { runTaskFolderGit } from './task-folder-git'
import { readUntrackedTextPreview } from './companion-untracked-text-preview'
import { guardWslUncPathAccess } from '../../../wsl/filesystem/wsl-unc-access-gate'

const MAX_DIFF_PREVIEW_BYTES = 48_000
const DIFF_CONFIG = ['core.quotePath=false', 'diff.mnemonicPrefix=false', 'diff.noprefix=false']
const DIFF_FLAGS = ['--no-ext-diff', '--no-textconv', '--no-color']
const DIFF_ARGS = [...DIFF_CONFIG.flatMap((setting) => ['-c', setting]), 'diff', ...DIFF_FLAGS]

// Desktop Store or a host runtime's store: both answer host-qualified worktree metadata.
type CompanionMetaStore = Parameters<typeof readWorktreeMetaForHost>[0] &
  Partial<Pick<RuntimeStore, 'getRepoForHost'>>

/** A Git member checkout recorded in this host's Task Folder workspace, matched by its root path. */
export function findCompanionGitMember(
  store: CompanionMetaStore,
  worktreeId: string,
  memberRootPath: string
): TaskFolderMemberCheckout | undefined {
  const members =
    readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)?.taskFolderMembers ?? []
  const targetPath = path.resolve(memberRootPath)
  const matching = members.filter(
    (entry) =>
      entry.kind === 'git' &&
      entry.mode !== 'shared' &&
      path.resolve(entry.checkoutPath) === targetPath
  )
  return matching.length === 1 ? matching[0] : undefined
}

export async function runCompanionMutation<T>(
  store: CompanionMetaStore,
  worktreeId: string,
  memberRootPath: string,
  run: (member: TaskFolderMemberCheckout) => Promise<T>
): Promise<T> {
  const meta = readWorktreeMetaForHost(store, worktreeId, LOCAL_EXECUTION_HOST_ID)
  const member = findCompanionGitMember(store, worktreeId, memberRootPath)
  if (!member || !meta || meta.isArchived) {
    throw new Error('Companion repository not found in this workspace')
  }
  return withWorkspaceMutation(meta.workspaceId ?? worktreeId, () =>
    runWithGitWorktreeOperationLock(member.checkoutPath, undefined, () => run(member))
  )
}

/** Only a user act (commit, push, a diff's open or Retry) may wake the member's stopped WSL distro. */
const onMember = <T>(member: TaskFolderMemberCheckout, wake: boolean, act: () => Promise<T>) =>
  guardWslUncPathAccess(member.checkoutPath, act, { wake })

export async function commitCompanionMember(args: {
  store: CompanionMetaStore
  worktreeId: string
  memberRootPath: string
  message: string
  expectedStatus?: string
  selectedPaths?: string[]
  stageAllIfIndexEmpty?: boolean
}): Promise<{ commitHash: string; committedStagedOnly: boolean; statusToken?: string }> {
  const trimmedMessage = args.message.trim()
  if (!trimmedMessage) {
    throw new Error('Commit message is required')
  }
  return runCompanionMutation(args.store, args.worktreeId, args.memberRootPath, (member) =>
    onMember(member, true, async () => {
      const committedStagedOnly = await prepareReviewedCommit(member, args)
      await assertMemberIdentity(member)
      const branch = await runTaskFolderGit(member.checkoutPath, [
        'symbolic-ref',
        '--quiet',
        '--short',
        'HEAD'
      ]).catch(() => null)
      await runTaskFolderGit(member.checkoutPath, ['commit', '-m', trimmedMessage])
      const hash = await runTaskFolderGit(member.checkoutPath, ['rev-parse', 'HEAD'])
      const snapshot = await collectMultiRepoWorkspaceStatus({
        workspaceRoot: member.checkoutPath,
        explicitMembers: [member],
        discoverNested: false
      }).catch(() => null)
      const currentHash = await runTaskFolderGit(member.checkoutPath, ['rev-parse', 'HEAD']).catch(
        () => null
      )
      const currentBranch = await runTaskFolderGit(member.checkoutPath, [
        'symbolic-ref',
        '--quiet',
        '--short',
        'HEAD'
      ]).catch(() => null)
      return {
        commitHash: (
          await runTaskFolderGit(member.checkoutPath, ['rev-parse', '--short', hash.trim()])
        ).trim(),
        committedStagedOnly,
        ...(branch &&
        currentBranch === branch &&
        snapshot?.repositories[0]?.branch === branch.trim() &&
        currentHash === hash
          ? { statusToken: snapshot.repositories[0].statusToken }
          : {})
      }
    })
  )
}

export async function pushCompanionMember(args: {
  store: CompanionMetaStore
  worktreeId: string
  memberRootPath: string
  expectedStatus?: string
  pushTarget?: GitPushTarget
  forceWithLease?: boolean | GitPushLease
  setUpstream?: boolean
}): Promise<{ branch: string; remote: string; compareUrl: string | null }> {
  return runCompanionMutation(args.store, args.worktreeId, args.memberRootPath, (member) =>
    onMember(member, true, () => {
      const overrides = readWorktreeMetaForHost(
        args.store,
        args.worktreeId,
        LOCAL_EXECUTION_HOST_ID
      )?.workspaceGitReviews?.[memberReviewKey(member)]
      const repo = member.repoId
        ? args.store.getRepoForHost?.(member.repoId, LOCAL_EXECUTION_HOST_ID)
        : undefined
      return pushFoundCompanionMember(
        member,
        args.expectedStatus,
        args.pushTarget,
        args.forceWithLease,
        args.setUpstream,
        {
          baseRef: overrides?.baseRef === undefined ? member.baseRef : overrides.baseRef,
          codeCommit: repo?.path === member.sourcePath ? repo.codeCommit : undefined
        }
      )
    })
  )
}

function checkedDiffPath(filePath: string, root: string): string {
  // Status paths are Git-reported; a POSIX backslash is part of the name, not a separator.
  const normalizedRel = gitReportedPath(filePath, root, {}).replace(/^\.\//, '')
  if (
    !normalizedRel ||
    normalizedRel.startsWith('/') ||
    normalizedRel.split('/').some((seg) => seg === '..' || seg === '.git')
  ) {
    throw new Error('Invalid file path')
  }

  return normalizedRel
}

export async function getCompanionFileDiff(args: {
  store: CompanionMetaStore
  worktreeId: string
  memberRootPath: string
  filePath: string
  oldPath?: string
  untracked?: boolean
  wakeWslDistro?: boolean
}): Promise<{ diff: string }> {
  const member = findCompanionGitMember(args.store, args.worktreeId, args.memberRootPath)
  if (!member) {
    throw new Error('Repository not found in this workspace')
  }
  return onMember(member, args.wakeWslDistro === true, async () => {
    await assertMemberIdentity(member)
    const normalizedRel = checkedDiffPath(args.filePath, member.checkoutPath)
    if (args.untracked) {
      const rootReal = await fs.realpath(member.checkoutPath)
      const candidate = path.join(rootReal, ...normalizedRel.split('/'))
      // Resolve parent links for containment, but preview a final symlink as Git stores it.
      const parent = await fs.realpath(path.dirname(candidate))
      const fileReal = path.join(parent, path.basename(candidate))
      const rel = path.relative(rootReal, fileReal)
      if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
        throw new Error('File path outside repository root')
      }
      const stat = await fs.lstat(fileReal)
      const truncated = stat.size > MAX_DIFF_PREVIEW_BYTES
      const text = stat.isSymbolicLink()
        ? await fs.readlink(fileReal)
        : stat.isFile()
          ? await readUntrackedTextPreview(fileReal, MAX_DIFF_PREVIEW_BYTES, truncated, stat)
          : null
      if (!text) {
        return { diff: '' }
      }
      const suffix = truncated ? '\n... (file preview truncated)' : ''
      // As in Git, a final newline ends the last line; it must not render as one more empty row.
      const lines = text
        .replace(/\n$/, '')
        .split('\n')
        .map((line) => `+${line}`)
      return { diff: `--- /dev/null\n+++ b/${normalizedRel}\n${lines.join('\n')}${suffix}` }
    }

    const pathspec = literalPathspec(normalizedRel, member.checkoutPath, {})
    const stagedPaths = [pathspec]
    if (args.oldPath) {
      stagedPaths.push(
        literalPathspec(checkedDiffPath(args.oldPath, member.checkoutPath), member.checkoutPath, {})
      )
    }
    const [stagedDiff, unstagedDiff] = await Promise.all([
      runTaskFolderGit(member.checkoutPath, [...DIFF_ARGS, '--cached', '--', ...stagedPaths]),
      runTaskFolderGit(member.checkoutPath, [...DIFF_ARGS, '--', pathspec])
    ])
    const diff =
      stagedDiff.trim() && unstagedDiff.trim()
        ? `=== Staged (will be committed) ===\n${stagedDiff.trimEnd()}\n\n=== Unstaged (not in commit) ===\n${unstagedDiff.trimEnd()}`
        : stagedDiff.trim()
          ? stagedDiff
          : unstagedDiff
    const trimmed =
      diff.length > MAX_DIFF_PREVIEW_BYTES
        ? `${sliceAtCodeUnitLimit(diff, MAX_DIFF_PREVIEW_BYTES).replace(/\n$/, '')}\n... (diff truncated)`
        : diff
    return { diff: trimmed }
  })
}
