import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { hostWorktreeTarget } from '../../../../shared/worktree/host-qualified-identity'
import {
  closeTestStores,
  createStore,
  testState
} from '../../../persistence/persistence-test-harness'
import {
  acquireWatcherRemovalGate,
  TerminalRemovalInProgressError
} from '../../../workspaces/removal/watcher-removal-gate'
import { beginPtySpawnForWorktree } from './fresh-spawn-routing'
import { resolvePtySpawnStartupCwd } from './spawn-cwd'

it('fences the removing folder instance and any cwd in it, but admits its sibling', async () => {
  testState.dir = await mkdtemp(join(tmpdir(), 'orca-pty-removal-'))
  const removing = 'repo::/project::workspace:00000000-0000-4000-8000-000000000001'
  const sibling = 'repo::/project::workspace:00000000-0000-4000-8000-000000000002'
  const gate = acquireWatcherRemovalGate('/project/a')
  try {
    const store = createStore()
    store.setWorktreeMeta(hostWorktreeTarget({ id: removing, hostId: 'local' }), {
      taskFolderRoot: '/project/a'
    })
    store.setWorktreeMeta(hostWorktreeTarget({ id: sibling, hostId: 'local' }), {
      taskFolderRoot: '/project/b'
    })
    const resolve = resolvePtySpawnStartupCwd.bind(null, store)
    const begin = (worktreeId: string, cwd: string) =>
      beginPtySpawnForWorktree({ worktreeId }, resolve(worktreeId, cwd), resolve)

    const finish = begin(sibling, 'server')
    finish()
    expect(() => begin(removing, '/elsewhere')).toThrow(TerminalRemovalInProgressError)
    expect(() => begin(sibling, '../a/server')).toThrow(TerminalRemovalInProgressError)
  } finally {
    gate.release()
    await closeTestStores()
    await rm(testState.dir, { recursive: true, force: true })
  }
})
