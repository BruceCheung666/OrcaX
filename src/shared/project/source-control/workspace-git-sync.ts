import type { MultiRepoRepositoryStatus } from './multi-repo-source-control-types'
import { isSafeGitRemoteName } from '../../git/remotes/git-push-target-validation'

export function workspaceSyncTarget(repo: MultiRepoRepositoryStatus) {
  const { branch, upstream, headOid: head } = repo
  if (
    !branch ||
    !head ||
    !upstream ||
    !upstream.endsWith(`/${branch}`) ||
    repo.error ||
    !repo.statusToken ||
    repo.changes.length ||
    (repo.ahead && repo.behind)
  ) {
    return null
  }
  const remoteName = upstream.slice(0, -branch.length - 1)
  return isSafeGitRemoteName(remoteName) ? { remoteName, branchName: branch, head } : null
}
