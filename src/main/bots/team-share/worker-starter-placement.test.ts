import { afterEach, expect, it } from 'vitest'
import { startingDispatchCreator } from '../../runtime/rpc/methods/orchestration/runs/dispatch-creator'
import type { DispatchCreator } from '../../runtime/orchestration/db/dispatch-depth'
import { hostChatsOf, sessionCreator, startWorker } from './home-worker-start.test-support'
import { openTerminal, startTerminalsOnTheHost } from './teammate-terminals.test-support'
import { O, rig, settleTeammateRig } from './teammate-tabs.test-support'
import { toAppSshPtyId } from '../../../shared/remote-runtime/ssh/ssh-pty-id'

afterEach(settleTeammateRig)

type Rig = Awaited<ReturnType<typeof rig>>

/** The four ways a Run starts with no chat of the Home's naming its person, by the owner. */
async function fourStarts(r: Rig) {
  startTerminalsOnTheHost(r)
  // A CLI call with no --from.
  const cli = await startWorker(r, { kind: 'system' }, r.home)
  // The coordinator loop: a system root carrying the starter its Run was stamped with.
  const run = r.runtime.getOrchestrationDb().createCoordinatorRun({
    spec: 'loop',
    coordinatorHandle: 'coordinator',
    starter: startingDispatchCreator(r.runtime, undefined, undefined, undefined).starter
  })
  const loop = await startWorker(
    r,
    { kind: 'system', ...(run.starter_person ? { starter: run.starter_person } : {}) },
    r.home
  )
  // A chat in another workspace, created by this caller.
  const elsewhere = await startWorker(r, sessionCreator(O), r.home)
  // A terminal that started the Run and is gone by the time its worker is read.
  const terminal = await openTerminal(r, 'owner-desk')
  const creator: DispatchCreator = { kind: 'terminal', handle: terminal.terminal }
  const closed = await startWorker(r, creator, r.home)
  await r.runtime.onPtyExit(terminal.ptyId, 0)
  r.runtime['terminalIdentity'].removePty(terminal.ptyId)
  return [cli, loop, elsewhere, closed].map((worker) => worker.sessionId)
}

it('keeps the owner’s own workers in his list, as before teammates: CLI, loop, elsewhere, closed terminal', async () => {
  const r = await rig({ home: 'other' })
  const workers = await fourStarts(r)

  expect(await hostChatsOf(r, r.home)).toEqual(workers)
  expect(r.mine().chats).toEqual([])
  for (const worker of workers) {
    expect(r.runtime.chatTabPersonOf(worker)).toBe('owner')
    expect(r.host.isSessionTabVisible(worker)).toBe(true)
  }
})

/** The owner's window reloading its graph, as a renderer restart begins one: its handles cleared,
 *  live terminal reads refused until it settles. */
const reloadWindow = (r: Rig) =>
  r.runtime['beginGraphReload'](r.runtime['authoritativeWindowId'] ?? 1)

it('keeps the owner’s workers in his list when nothing names a teammate: a reloading window, a label, legacy SSH, an unregistered or closed terminal', async () => {
  const r = await rig({ home: 'other' })
  startTerminalsOnTheHost(r)
  const owners = await openTerminal(r, 'owner-desk')
  const closed = await openTerminal(r, 'owner-desk')
  await r.runtime.onPtyExit(closed.ptyId, 0)
  r.runtime['terminalIdentity'].bindPty(toAppSshPtyId('legacy-ssh', 'relay-pty'), 'term_legacy')
  reloadWindow(r)
  const handles = [
    owners.terminal,
    'orchestrator',
    'term_legacy',
    'term_unregistered',
    closed.terminal
  ]
  const workers: string[] = []
  for (const handle of handles) {
    workers.push((await startWorker(r, { kind: 'terminal', handle }, r.home)).sessionId)
  }

  expect(await hostChatsOf(r, r.home)).toEqual(workers)
  expect(r.mine().chats).toEqual([])
})
