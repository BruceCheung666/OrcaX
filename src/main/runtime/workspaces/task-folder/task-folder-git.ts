import { resolveHeadUpstreamSource } from '../../repositories/head-upstream-source'
import { chosenRemoteDefaultBase, taskFolderBaseCandidates } from './task-folder-remote-base'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parseWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { isMissingRemoteRefGitError } from '#shared/git/refs/git-missing-remote-ref'
import { isShowRefNoMatchError } from '#shared/git/refs/git-show-ref-no-match'
import { isSafeGitRefName } from '#shared/git/status/git-status-upstream-ref'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { isFullGitObjectId } from '../../../git/refs/resolution/commit-object-ref'
import type { LocalGitExecOptions } from '../../../git/refs/resolution/repo-default-base-ref'
import { probeLocalExactCommitRef } from '../../../git/worktrees/creation/worktree-base-ref-probe'
import type { RemoteTrackingBase } from '../../repositories/runtime-remote-fetch-controller'
import { resolveRemoteTrackingBase } from '../../repositories/remote-tracking-base-resolution'
import { runRemoteTrackingBaseFetch } from '../../repositories/runtime-remote-tracking-base-fetch'
import { REMOVAL_STAT_ARGS } from '../../../git/worktrees/removal/worktree-removal-preflight'
import { removeSymlinkOrJunction } from './task-folder-symlink'
import { refuseWslHostWindowsDrivePath } from '../../terminal/launch/wsl-host-windows-drive-guard'

export type TaskFolderRollbackItem = {
  kind: 'git' | 'folder'
  sourcePath: string
  checkoutPath: string
  createdBranch?: string
}

export async function rollbackTaskFolderItems(
  items: readonly TaskFolderRollbackItem[],
  taskRootPath?: string
): Promise<void> {
  const normalizedRoot = taskRootPath ? path.resolve(taskRootPath) : null
  for (const item of items.toReversed()) {
    try {
      if (item.kind === 'folder') {
        await removeSymlinkOrJunction(item.checkoutPath)
      } else {
        await runTaskFolderGit(item.sourcePath, [
          'worktree',
          'remove',
          '--force',
          '--',
          item.checkoutPath
        ])
        if (item.createdBranch && !item.createdBranch.startsWith('-')) {
          await runTaskFolderGit(item.sourcePath, ['branch', '-D', '--', item.createdBranch]).catch(
            () => undefined
          )
        }
      }
      if (normalizedRoot) {
        let dir = path.dirname(path.resolve(item.checkoutPath))
        while (dir !== normalizedRoot && dir.startsWith(`${normalizedRoot}${path.sep}`)) {
          await fs.rmdir(dir).catch(() => undefined)
          dir = path.dirname(dir)
        }
      }
    } catch {
      // Best-effort rollback for partial failures.
    }
  }
}

export async function runTaskFolderGit(cwd: string, args: readonly string[]): Promise<string> {
  // Every member worktree (plain-folder and Git-anchored) is added here; a WSL host's Windows
  // drive never gets one, whatever the catalog says.
  if (args[0] === 'worktree' && args[1] === 'add') {
    await refuseWslHostWindowsDrivePath(cwd)
  }
  const wslDistro = parseWslUncPath(cwd)?.distro
  const result = await gitExecFileAsync([...args], {
    cwd,
    ...(wslDistro ? { wslDistro } : {})
  })
  return result.stdout.trim()
}

export async function isTaskFolderGitDirty(checkoutPath: string): Promise<boolean> {
  const status = await runTaskFolderGit(checkoutPath, [
    ...REMOVAL_STAT_ARGS,
    'status',
    '--porcelain',
    '--untracked-files=normal',
    '--no-renames'
  ])
  return status.length > 0
}

export function assertSafeGitArg(value: string, label: string): string {
  const trimmed = value.trim()
  if (!trimmed || trimmed.startsWith('-') || trimmed.includes('\0')) {
    throw new Error(`Invalid git ${label}: ${value}`)
  }
  return trimmed
}

export async function taskFolderBranchExists(
  repoPath: string,
  branchName: string
): Promise<boolean> {
  if (!branchName.trim() || branchName.trim().startsWith('-') || branchName.includes('\0')) {
    return false
  }
  try {
    const ref = `refs/heads/${branchName}`
    await runTaskFolderGit(repoPath, ['show-ref', '--verify', '--quiet', ref])
    return true
  } catch {
    return false
  }
}

export type MemberBase = {
  repoPath: string
  memberDisplayName: string
  memberOverrideBase?: string
  requestedBaseBranch?: string
  memberDefaultBase?: string
  memberDefaultRemote?: string
  refreshRemoteBase?: boolean
  onWarning?: (warning: string) => void
}

export async function resolveMemberBranchRef(
  cwd: string,
  ref: string
): Promise<string | undefined> {
  const full = await runTaskFolderGit(cwd, [
    'rev-parse',
    '--verify',
    '--quiet',
    '--symbolic-full-name',
    '--end-of-options',
    ref
  ]).catch(() => '')
  return (full.startsWith('refs/heads/') || full.startsWith('refs/remotes/')) &&
    isSafeGitRefName(full)
    ? full
    : undefined
}

async function fetchMemberBase(
  args: MemberBase,
  tracking: RemoteTrackingBase,
  options: LocalGitExecOptions,
  reason: 'refresh' | 'missing'
): Promise<string | undefined> {
  let base = tracking
  if (tracking.branch === 'HEAD') {
    const target = await runTaskFolderGit(args.repoPath, [
      'symbolic-ref',
      '--quiet',
      tracking.ref
    ]).catch(() => null)
    const resolved = target && (await resolveRemoteTrackingBase(args.repoPath, target, options))
    if (!resolved || resolved.remote !== tracking.remote || resolved.branch === 'HEAD') {
      throw new Error(
        `Choose a base branch for "${args.memberDisplayName}". Could not resolve ${tracking.base}.`
      )
    }
    base = resolved
  }
  try {
    const timeout = reason === 'missing' ? 60_000 : 30_000
    await runRemoteTrackingBaseFetch(args.repoPath, base, options, timeout)
  } catch (error) {
    if (reason === 'refresh') {
      args.onWarning?.(
        `Could not refresh ${base.base} in "${args.memberDisplayName}". Using the cached base, which may be out of date.`
      )
      return base.ref
    }
    if (isMissingRemoteRefGitError(error)) {
      return
    }
    throw new Error(
      `Could not fetch "${base.base}" for "${args.memberDisplayName}". Check the remote, network and repository access.`,
      { cause: error }
    )
  }
  const fetched = await probeLocalExactCommitRef(args.repoPath, base.ref, options)
  if (fetched.status !== 'present') {
    throw new Error(
      `Could not verify "${base.base}" after fetching it for "${args.memberDisplayName}".`
    )
  }
  return base.ref
}

export async function resolveMemberTrackingRef(
  args: MemberBase,
  base: RemoteTrackingBase,
  options: LocalGitExecOptions,
  missing: 'fetch' | 'defer'
): Promise<string | undefined> {
  assertSafeGitArg(base.remote, 'remote')
  const probe = await probeLocalExactCommitRef(args.repoPath, base.ref, options)
  if (probe.status === 'unknown') {
    throw new Error(`Could not verify "${base.base}" in "${args.memberDisplayName}".`)
  }
  if (probe.status === 'absent') {
    return missing === 'fetch' ? fetchMemberBase(args, base, options, 'missing') : undefined
  }
  return args.refreshRemoteBase ? fetchMemberBase(args, base, options, 'refresh') : base.ref
}

/** Fetches a member's base; returns the warning to show if the cached one ends up being used. */
async function refreshMemberBase(
  args: MemberBase,
  base: RemoteTrackingBase,
  options: LocalGitExecOptions
): Promise<string | undefined> {
  assertSafeGitArg(base.remote, 'remote')
  try {
    await runRemoteTrackingBaseFetch(args.repoPath, base, options, 30_000)
    return undefined
  } catch {
    return staleMemberBaseWarning(args, base)
  }
}

function staleMemberBaseWarning(args: MemberBase, base: RemoteTrackingBase): string {
  return `Could not refresh ${base.base} in "${args.memberDisplayName}". Using the cached base, which may be out of date.`
}

/** The refreshed upstream of a member with no named base, unless its HEAD has commits of its own. */
export async function refreshedMemberUpstream(args: MemberBase): Promise<string | undefined> {
  const wslDistro = parseWslUncPath(args.repoPath)?.distro
  const options = wslDistro ? { wslDistro } : {}
  try {
    const upstream = await runTaskFolderGit(args.repoPath, [
      'rev-parse',
      '--symbolic-full-name',
      '@{upstream}'
    ])
    const base = await resolveRemoteTrackingBase(args.repoPath, upstream, options)
    if (!base) {
      return undefined
    }
    const source = await resolveHeadUpstreamSource(args.repoPath, base.ref, options)
    const staleWarning = source
      ? await refreshMemberBase(args, { ...base, ...source }, options)
      : staleMemberBaseWarning(args, base)
    await runTaskFolderGit(args.repoPath, ['merge-base', '--is-ancestor', 'HEAD', base.ref])
    if (staleWarning) {
      args.onWarning?.(staleWarning)
    }
    return base.ref
  } catch {
    // No upstream, or local commits it lacks: Git starts from HEAD.
    return undefined
  }
}

export async function resolveTaskFolderMemberBaseRef(
  args: MemberBase
): Promise<string | undefined> {
  const rawRemote = args.memberDefaultRemote?.trim()
  const remote = assertSafeGitArg(rawRemote || 'origin', 'remote')
  const remoteDefault = rawRemote && `${remote}/HEAD`
  const override = args.memberOverrideBase?.trim()
  const projectBase = args.memberDefaultBase?.trim() || remoteDefault
  const bases = override ? [override] : [args.requestedBaseBranch?.trim(), projectBase]
  const wslDistro = parseWslUncPath(args.repoPath)?.distro
  const options = wslDistro ? { wslDistro } : {}
  for (const requested of new Set(bases)) {
    let missing: RemoteTrackingBase | undefined
    for (const name of taskFolderBaseCandidates(requested, remote)) {
      const ref =
        name === remoteDefault
          ? ((await chosenRemoteDefaultBase(args.repoPath, remote, options)) ?? name)
          : name
      const tracking = await resolveRemoteTrackingBase(args.repoPath, ref, options)
      const candidate = tracking
        ? await resolveMemberTrackingRef(args, tracking, options, 'defer')
        : ref
      if (!candidate) {
        if (
          tracking &&
          !['HEAD', '@'].includes(tracking.branch) &&
          !isFullGitObjectId(tracking.branch)
        ) {
          missing = tracking
        }
        if (ref === requested) {
          break
        }
        continue
      }
      if (!tracking) {
        try {
          const verify = ['rev-parse', '--verify', '--quiet', '--end-of-options']
          await runTaskFolderGit(args.repoPath, [...verify, `${candidate}^{commit}`])
        } catch (error) {
          if (!isShowRefNoMatchError(error)) {
            throw error
          }
          continue
        }
      }
      if (!candidate.startsWith('refs/') || candidate.endsWith('/HEAD')) {
        return (await resolveMemberBranchRef(args.repoPath, candidate)) ?? candidate
      }
      return candidate
    }
    // Prefer an available local spelling before fetching an uncached remote branch.
    if (missing) {
      const fetched = await fetchMemberBase(args, missing, options, 'missing')
      if (fetched) {
        return fetched
      }
    }
  }
  const required = override || projectBase
  if (required) {
    throw new Error(
      `Base branch "${required}" was not found in project member "${args.memberDisplayName}"`
    )
  }
  return undefined
}
