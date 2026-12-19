import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { WORKTREE_META_PERSISTED_DEFAULTS } from '../../../../shared/worktree/metadata/meta-persisted-defaults'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { collectMultiRepoWorkspaceStatus } from '../source-control/multi-repo-status-aggregator'
import { syncWorkspaceMember } from './sync-workspace-member'

it('leaves both tips intact when fetching reveals divergence after the user reviewed a push', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-member-sync-')))
  const cwd = join(root, 'api')
  const remote = join(root, 'origin.git')
  const git = async (dir: string, ...args: string[]) =>
    (
      await gitExecFileAsync(
        [
          '-c',
          'user.name=Test',
          '-c',
          'user.email=test@example.test',
          '-c',
          'commit.gpgSign=false',
          '-c',
          'core.hooksPath=.git/no-hooks',
          ...args
        ],
        { cwd: dir }
      )
    ).stdout.trim()
  const member = {
    memberId: 'api',
    displayName: 'api',
    kind: 'git' as const,
    sourcePath: cwd,
    checkoutPath: cwd,
    relativePath: 'api'
  }
  const store = {
    getWorktreeMetaForHost: () => ({
      ...WORKTREE_META_PERSISTED_DEFAULTS,
      taskFolderRoot: root,
      taskFolderMembers: [member],
      displayName: 'order',
      comment: '',
      isUnread: false,
      lastActivityAt: 0,
      sortOrder: 0
    })
  }
  try {
    await git(root, 'init', '--quiet', cwd)
    await git(root, 'init', '--quiet', '--bare', remote)
    await git(cwd, 'symbolic-ref', 'HEAD', 'refs/heads/main')
    await git(cwd, 'commit', '--allow-empty', '-qm', 'base')
    await git(cwd, 'remote', 'add', 'origin', remote)
    await git(cwd, 'push', '-qu', 'origin', 'main')
    await git(cwd, 'commit', '--allow-empty', '-qm', 'local')
    const { repositories } = await collectMultiRepoWorkspaceStatus({
      workspaceRoot: root,
      explicitMembers: [member],
      discoverNested: false
    })
    expect(repositories[0].ahead).toBe(1)
    const tip = await git(remote, 'commit-tree', 'main^{tree}', '-p', 'main', '-m', 'upstream')
    await git(remote, 'update-ref', 'refs/heads/main', tip)
    await expect(
      syncWorkspaceMember(store, 'order', {
        memberRootPath: cwd,
        expectedStatus: repositories[0].statusToken
      })
    ).rejects.toThrow(/diverged/)
    expect(await git(cwd, 'log', '-1', '--format=%s')).toBe('local')
    expect(await git(remote, 'log', '-1', '--format=%s', 'main')).toBe('upstream')
    expect(await git(cwd, 'rev-parse', 'origin/main')).toBe(tip)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
