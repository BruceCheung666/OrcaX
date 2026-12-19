import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import {
  isFolderWorkspaceInstanceId,
  splitWorktreeIdForFilesystem
} from '../../../../shared/worktree/id'
import type { IPtyProvider } from '../../../providers/pty/provider-contract'
import { beginTerminalInstall } from '../../../workspaces/removal/watcher-removal-gate'
import type { PtySpawnOperationState } from '../spawn/spawn-operation-state'

export function isClaudeLaunchCommand(command: string | undefined): boolean {
  if (!command) {
    return false
  }
  return /(^|[\s;&|('"`])(?:[^\s;&|('"`]*[\\/])?claude(?:\.cmd|\.exe)?($|[\s;&|)'"`])/i.test(
    command
  )
}

export function routesFreshSpawnsToLocalProvider(provider: IPtyProvider): boolean {
  return provider.routesFreshSpawnsToLocalProvider === true
}

export function recoverFreshSpawnProviderRouting(
  provider: IPtyProvider,
  sessionId: string | undefined,
  isNewSession = sessionId === undefined
): Promise<boolean> | undefined {
  if ((!isNewSession && sessionId) || !routesFreshSpawnsToLocalProvider(provider)) {
    return
  }
  return provider.recoverFreshSpawnRouting?.()
}

export function beginPtySpawnForWorktree(
  { worktreeId, connectionId }: Pick<PtySpawnOperationState['args'], 'worktreeId' | 'connectionId'>,
  cwd: string | undefined,
  resolveStartupCwd: PtySpawnOperationState['deps']['resolvePtySpawnStartupCwd']
): () => void {
  // A folder instance ID encodes the shared project path, even when it owns a separate directory.
  const folderRoot =
    worktreeId && isFolderWorkspaceInstanceId(worktreeId)
      ? resolveStartupCwd(worktreeId, '.', undefined, connectionId)
      : undefined
  const worktreePath = worktreeId
    ? (folderRoot ?? splitWorktreeIdForFilesystem(worktreeId)?.worktreePath)
    : undefined
  const installPaths = new Map<string, string>()
  for (const candidate of [worktreePath, cwd]) {
    if (candidate) {
      installPaths.set(normalizeRuntimePathForComparison(candidate), candidate)
    }
  }
  const finishes: (() => void)[] = []
  try {
    for (const candidate of installPaths.values()) {
      finishes.push(beginTerminalInstall(candidate, connectionId ?? undefined))
    }
  } catch (error) {
    // Worktree identity and cwd may name different roots; unwind prior admissions before rejecting.
    for (let index = finishes.length - 1; index >= 0; index -= 1) {
      finishes[index]!()
    }
    throw error
  }
  return () => {
    for (let index = finishes.length - 1; index >= 0; index -= 1) {
      finishes[index]!()
    }
  }
}
