// Legacy terminals count toward totals without exposing identities or joining the owner's lists.
import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { chatTabCommandsSettled } from '../../runtime/terminal/layout/session-layout-apply.test-fixture'
import { root } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import type { MemorySnapshot } from '../../../shared/diagnostics/process-stats-types'
import { personWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import { mintServePtySessionId } from '../../../shared/terminal/pty/lifecycle/pty-session-id-format'
import { collectMemorySnapshot } from '../../memory/collector'
import { buildProcessIndex, type ProcRow } from '../../memory/process-index'
import { partitionRegisteredPtys, registerPty, unregisterPty } from '../../memory/pty-registry'
import { hydrateLocalPtyRegistryAtBoot } from '../../memory/hydrate-local-pty-registry'
import { ptyIdOfKillTarget } from '../../memory/teammate-resource-usage'
import { toPairedMemoryReply } from '../../memory/memory-snapshot-paired-reply'
import {
  disconnectDaemon,
  installDaemonProvider
} from '../../daemon/providers/lifecycle/daemon-provider-state'
import type { DaemonProvider } from '../../daemon/providers/lifecycle/daemon-provider-routing'
import type { SessionInfo } from '../../daemon/protocol/daemon-session-info'
import { getLocalPtyProvider, setLocalPtyProvider } from '../../ipc/pty/provider/registry'
import { installPtySessionListingIpcHandler } from '../../ipc/pty/ipc/session-listing'
import {
  noopPtyIpcSurface,
  setPtyHostBindings,
  type PtyIpcSurface
} from '../../ipc/pty/pty-host-bindings'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { rig, settleTeammateRig, TEAMMATE } from './teammate-tabs.test-support'
import { openTerminal, startTerminalsOnTheHost } from './teammate-terminals.test-support'
const rows: ProcRow[] = []
vi.mock('../../memory/host-process-index', () => ({
  enumerateHostProcesses: async () => buildProcessIndex([...rows], null, 'rss')
}))
vi.mock('../../memory/host-memory', () => ({
  collectHostMemory: async () => ({
    totalMemory: 64e9,
    freeMemory: 32e9,
    availableMemory: 32e9,
    availableMemorySource: 'free-memory',
    usedMemory: 32e9,
    memoryUsagePercent: 50,
    cpuCoreCount: 8,
    loadAverage1m: 1
  })
}))

const priorProvider = getLocalPtyProvider()
const releases: (() => void)[] = []
afterEach(async () => {
  releases.splice(0).forEach((release) => release())
  rows.length = 0
  await disconnectDaemon()
  setLocalPtyProvider(priorProvider)
  setPtyHostBindings({})
  await settleTeammateRig()
})

const MB = 1024 * 1024
const proc = (pid: number, memory: number, cpu = 1): ProcRow => ({ pid, ppid: 1, cpu, memory })

function terminal(ptyId: string, worktreeId: string, pid: number): void {
  registerPty({ ptyId, worktreeId, sessionId: ptyId, paneKey: null, pid })
  releases.push(() => unregisterPty(ptyId))
}

/** What the owner's own panel reads of a sample: rows (without their running history), the Agents
 *  figure and the app's usage. */
const ownerView = (snapshot: MemorySnapshot) =>
  JSON.stringify({
    worktrees: snapshot.worktrees.map(({ history: _history, ...row }) => row),
    agentProcesses: snapshot.agentProcesses,
    app: { ...snapshot.app, history: [] }
  })

const PsRows = z.object({
  worktrees: z.array(z.looseObject({ worktreeId: z.string(), liveTerminalCount: z.number() }))
})
const Listed = z.object({
  terminals: z.array(z.looseObject({ ptyId: z.string().nullable() }))
})

const sessionInfo = (sessionId: string, pid: number): SessionInfo => ({
  sessionId,
  state: 'running',
  shellState: 'ready',
  isAlive: true,
  pid,
  cwd: root,
  cols: 80,
  rows: 24,
  createdAt: 1
})

it('counts surviving teammate terminals after a host restart without changing the owner’s lists', async () => {
  if (hasAppEnvironment()) {
    vi.spyOn(getAppEnvironment(), 'getAppMetrics').mockReturnValue([])
  }
  const r = await rig()
  startTerminalsOnTheHost(r)
  const owners = await openTerminal(r, 'owner-desk')
  await chatTabCommandsSettled()

  const remoteHome = r.profile.createFolderWorkspace({
    projectGroupId: r.groupId,
    folderPath: root,
    name: 'Remote home',
    connectionId: 'ssh-remote'
  })
  const survivingMatePtyId = mintServePtySessionId(
    personWorkspaceKey({ folderWorkspaceId: r.folderId, ...TEAMMATE }),
    'surviving-local'
  )
  const remoteMatePtyId = mintServePtySessionId(
    personWorkspaceKey({ folderWorkspaceId: remoteHome.id, ...TEAMMATE }),
    'surviving-remote'
  )

  const daemonSessions: SessionInfo[] = [sessionInfo(owners.ptyId, 101)]
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: hydration and pty:listSessions read only listSessions, listProcesses and disconnectOnly.
  const daemonAdapter = {
    listSessions: async () => [...daemonSessions],
    listProcesses: async () =>
      daemonSessions.map((session) => ({
        id: session.sessionId,
        cwd: session.cwd ?? root,
        title: ''
      })),
    disconnectOnly: async () => {}
  } as unknown as DaemonProvider
  installDaemonProvider(null, daemonAdapter)

  const handlers = new Map<string, Parameters<PtyIpcSurface['handle']>[1]>()
  setPtyHostBindings({
    ipc: {
      ...noopPtyIpcSurface,
      handle: (channel, listener) => {
        handlers.set(channel, listener)
      }
    }
  })
  installPtySessionListingIpcHandler({
    getLocalPtyProviderStartupPromise: () => undefined,
    ptyRecordOf: (ptyId) => r.runtime.ptyRecordOf(ptyId)
  })
  const ownerLists = async () =>
    JSON.stringify({
      sessions: z
        .array(z.looseObject({ id: z.string() }))
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the listing reads no field of its event without a view admission.
        .parse(await handlers.get('pty:listSessions')!({} as IpcMainInvokeEvent, undefined))
        .map((session) => session.id),
      ps: PsRows.parse(await r.call('owner-desk', 'worktree.ps', {})).worktrees.find(
        (row) => row.worktreeId === r.workspace
      )?.liveTerminalCount,
      terminals: Listed.parse(
        await r.call('owner-desk', 'terminal.list', { worktree: `id:${r.workspace}` })
      ).terminals.map((row) => row.ptyId),
      ownerRegistry: partitionRegisteredPtys().owner.map((pty) => pty.ptyId),
      tabs: await r.ownerView()
    })

  rows.push(proc(101, 100 * MB), proc(201, 300 * MB, 5), proc(203, 500 * MB, 9))
  terminal(owners.ptyId, r.workspace, 101)
  const beforeSnapshot = await collectMemorySnapshot(r.profile)
  const beforeLists = await ownerLists()

  // Simulate a cold host restart: pty-registry starts empty while daemon sessions survived.
  unregisterPty(owners.ptyId)
  daemonSessions.push(sessionInfo(survivingMatePtyId, 201), sessionInfo(remoteMatePtyId, 203))
  releases.push(
    () => unregisterPty(owners.ptyId),
    () => unregisterPty(survivingMatePtyId),
    () => unregisterPty(remoteMatePtyId)
  )

  await hydrateLocalPtyRegistryAtBoot(r.profile)

  // Surviving local teammate terminal hydrates into teammates only; remote-home teammate is ignored.
  expect(partitionRegisteredPtys().owner.map((pty) => pty.ptyId)).toEqual([owners.ptyId])
  expect(partitionRegisteredPtys().teammates.map((pty) => pty.ptyId)).toEqual([survivingMatePtyId])
  expect(await ownerLists()).toBe(beforeLists)

  const afterSnapshot = await collectMemorySnapshot(r.profile)
  expect(ownerView(afterSnapshot)).toBe(ownerView(beforeSnapshot))
  expect(afterSnapshot.totalMemory - beforeSnapshot.totalMemory).toBe(300 * MB)
  expect(afterSnapshot.teammates).toBeUndefined()
  expect(JSON.stringify(afterSnapshot)).not.toContain('person:')
  expect(() => ptyIdOfKillTarget('teammate-terminal:0')).toThrow()

  const replyAfter = toPairedMemoryReply(afterSnapshot)
  const replyBefore = toPairedMemoryReply(beforeSnapshot)
  expect(replyAfter.teammates).toBeUndefined()
  expect(replyAfter.totalMemory - replyBefore.totalMemory).toBe(300 * MB)
})
