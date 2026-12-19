import { isSafeGitRefName } from '../../../../shared/git/status/git-status-upstream-ref'
import type { WorkspaceMember } from '../../../../shared/workspace/workspace'
import { needsMemberCreationBaseLookup } from '../../../../shared/workspace/workspace-git-member'
import { worktreeBaseRefFamily } from '../../../../shared/worktree/base-refs/base-ref'
import { resolveMemberBranchRef, runTaskFolderGit } from '../task-folder/task-folder-git'

const CREATED_FROM = 'branch: Created from '

export async function readMemberCreationBase(member: WorkspaceMember): Promise<string | undefined> {
  const branch = `refs/heads/${member.branch}`
  if (!needsMemberCreationBaseLookup(member) || !isSafeGitRefName(branch)) {
    return
  }
  const entry = await runTaskFolderGit(member.checkoutPath, [
    'log',
    '-g',
    '--max-count=1',
    '--no-show-signature',
    '--format=%gs',
    `--grep-reflog=^${CREATED_FROM}`,
    branch,
    '--'
  ]).catch(() => '')
  if (!entry.startsWith(CREATED_FROM)) {
    return
  }
  const start = entry.slice(CREATED_FROM.length)
  if (
    start === 'HEAD' ||
    start === '@' ||
    start.startsWith('-') ||
    !isSafeGitRefName(`refs/heads/${start}`) ||
    (member.baseRef &&
      start !== member.baseRef &&
      start !== `refs/remotes/${member.baseRef}` &&
      worktreeBaseRefFamily(start) !== member.baseRef)
  ) {
    return
  }
  const ref = await resolveMemberBranchRef(member.checkoutPath, start)
  return ref === branch ? undefined : ref
}
