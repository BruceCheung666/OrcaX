import { runtimePathsEqual, type ResolvedWorktree } from './runtime-worktree-path-identity'
import { resolveWorktreeHostRouting } from './worktree-launch-host-repo'
import { createRepoRowExecutionHostLookup } from '../../../../shared/execution-host/worktree-execution-host-resolution'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../shared/repository/repo-types'

export function workspaceOwnsPath(worktree: ResolvedWorktree, targetPath: string): boolean {
  return (
    runtimePathsEqual(worktree.path, targetPath) ||
    !!worktree.taskFolderMembers?.some(
      (member) =>
        member.kind === 'git' &&
        member.mode !== 'existing' &&
        runtimePathsEqual(member.checkoutPath, targetPath)
    )
  )
}

export function matchWorkspacePath(
  worktrees: ResolvedWorktree[],
  targetPath: string,
  getRepos: () => Repo[]
): ResolvedWorktree[] {
  let candidates = worktrees.filter((row) => workspaceOwnsPath(row, targetPath))
  if (candidates.length > 1) {
    const repos = getRepos()
    const lookup = createRepoRowExecutionHostLookup(repos)
    const routes = candidates.map((worktree) => resolveWorktreeHostRouting(repos, worktree, lookup))
    const hostIds = new Set(
      routes.flatMap((route) => (route.kind === 'resolved' ? [route.hostId] : []))
    )
    // Why: duplicate registrations on one host describe one checkout; identical paths on different
    // hosts, or separate folder-project sessions at one path, do not.
    if (
      routes.every(
        (route) => route.kind === 'resolved' && !(route.repo && isFolderRepo(route.repo))
      ) &&
      hostIds.size === 1
    ) {
      candidates = [candidates[0]]
    }
  }
  return candidates
}
