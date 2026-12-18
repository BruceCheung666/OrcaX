// Legacy workspaces must be cleared without touching the owner's tabs or processes.
import { randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { toAppSshPtyId } from '../../../shared/remote-runtime/ssh/ssh-pty-id'
import { mintServePtySessionId } from '../../../shared/terminal/pty/lifecycle/pty-session-id-format'
import { chatTabCommandsSettled } from '../../runtime/terminal/layout/session-layout-apply.test-fixture'
import { getRuntimeBrowserPageRegistry } from '../../runtime/browser/client-pages/runtime-browser-page-registry'
import { setRuntimeBrowserCommandsFactory } from '../../runtime/browser/installation/runtime-browser-commands-factory'
import { personWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import { TEAMMATE_HOMES_SESSION_PARTITION } from '../../../shared/workspace-session/teammate-homes-session-partition'
import { rig, settleTeammateRig, TEAMMATE } from './teammate-tabs.test-support'
import { openTerminal, startTerminalsOnTheHost } from './teammate-terminals.test-support'
import {
  hostPagesOnTheCallersComputer,
  openPage,
  ownersSide,
  servePagesHeadless
} from './teammate-browser-pages.test-support'
import { ownerWindowProbe } from './owner-window-probe.test-support'

afterEach(async () => {
  setRuntimeBrowserCommandsFactory(null)
  await settleTeammateRig()
})

it('ends a removed teammate’s terminals and pages and drops their own workspace, owner untouched', async () => {
  servePagesHeadless()
  const r = await rig()
  hostPagesOnTheCallersComputer(r)
  startTerminalsOnTheHost(r)
  const K = personWorkspaceKey({
    folderWorkspaceId: r.workspace.slice('folder:'.length),
    ...TEAMMATE
  })
  const pages = getRuntimeBrowserPageRegistry(r.runtime)
  const ownersTerminal = await openTerminal(r, 'owner-desk')
  const terminal = await openTerminal(r, 'mate-desk')
  const page = await openPage(r, 'mate-desk')
  await chatTabCommandsSettled()
  const saved = () => r.runtime['store']?.getWorkspaceSession?.(TEAMMATE_HOMES_SESSION_PARTITION)
  // Live and saved before: the removal has something to end.
  expect(r.runtime['ptysById'].get(terminal.ptyId)?.connected).toBe(true)
  expect(pages.getPage(page)?.workspaceId).toBe(K)
  expect(r.runtime['mobileSessionTabsByWorktree'].get(K)?.tabs).toHaveLength(2)
  expect(saved()?.unifiedTabs?.[K]).toHaveLength(2)
  const before = await ownersSide(r)
  const probe = ownerWindowProbe(r.runtime, r.profile, r.workspace, {
    ownerPtyIds: [ownersTerminal.ptyId]
  })
  const ownerBefore = await probe.ownerState()
  try {
    await r.runtime.endUnsharedTeammateWorkspaces()
    await chatTabCommandsSettled()

    expect(r.runtime['ptysById'].get(terminal.ptyId)?.connected ?? false).toBe(false)
    expect(pages.getPage(page)).toBeUndefined()
    expect(r.runtime['mobileSessionTabsByWorktree'].get(K)).toBeUndefined()
    expect(saved()?.unifiedTabs?.[K] ?? []).toEqual([])
    expect(saved()?.tabsByWorktree?.[K] ?? []).toEqual([])
    // The owner's terminal runs on, and nothing of the owner's moved.
    expect(r.runtime['ptysById'].get(ownersTerminal.ptyId)?.connected).toBe(true)
    expect(await ownersSide(r)).toBe(before)
    expect(await probe.ownerState()).toBe(ownerBefore)
  } finally {
    probe.close()
  }
})

it('ends a removed teammate’s terminals in main while the owner’s window reloads', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  const terminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  // A renderer restart begins: the window's graph is not ready to read.
  r.runtime['beginGraphReload'](r.runtime['authoritativeWindowId'] ?? 1)
  await r.runtime.endUnsharedTeammateWorkspaces()

  expect(r.runtime['ptysById'].get(terminal.ptyId)?.connected ?? false).toBe(false)
  expect(r.runtime['mobileSessionTabsByWorktree'].get(homeKey(r))).toBeUndefined()
})

it('ends at startup a teammate’s workspace whose share went while Orca was off, a terminal no run registered too', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  const K = homeKey(r)
  const terminal = await openTerminal(r, 'mate-desk')
  await chatTabCommandsSettled()
  // Terminals of theirs an earlier run left on the host and on an SSH host (its id inside the app's),
  // which this run never registered.
  const leftOver = mintServePtySessionId(K, randomUUID())
  const leftOverSsh = toAppSshPtyId('ssh-host', mintServePtySessionId(K, randomUUID()))
  const controller = r.runtime['ptyController']!
  const killed: string[] = []
  r.runtime.setPtyController({
    ...controller,
    listProcesses: async () => [
      { id: leftOver, cwd: '', title: '' },
      { id: leftOverSsh, cwd: '', title: '' }
    ],
    kill: (ptyId) => (killed.push(ptyId), controller.kill(ptyId))
  })
  const saved = () => r.runtime['store']?.getWorkspaceSession?.(TEAMMATE_HOMES_SESSION_PARTITION)
  expect(saved()?.unifiedTabs?.[K]).toHaveLength(1)

  r.runtime.finishInterruptedWorktreeRemovals()

  await vi.waitFor(() =>
    expect(killed.sort()).toEqual([leftOver, leftOverSsh, terminal.ptyId].sort())
  )
  await vi.waitFor(() => expect(saved()?.unifiedTabs?.[K] ?? []).toEqual([]))
  expect(r.runtime['mobileSessionTabsByWorktree'].get(K)).toBeUndefined()
})

it('drops a removed teammate’s workspace held only in fields beside its tabs (S-8)', async () => {
  const r = await rig({ firstOpen: true })
  const K = homeKey(r)
  const store = r.runtime['store']!
  const saved = () => store.getWorkspaceSession!(TEAMMATE_HOMES_SESSION_PARTITION)
  // Their list has no tab rows; only its open files, groups, pages and first-terminal mark are saved.
  store.setWorkspaceSession!(
    {
      ...saved(),
      openFilesByWorktree: { [K]: [] },
      tabGroups: { [K]: [] },
      clientHostedBrowserPagesByWorktree: { [K]: [] },
      defaultTerminalTabsAppliedByWorktreeId: { [K]: true }
    },
    TEAMMATE_HOMES_SESSION_PARTITION
  )

  await r.runtime.endUnsharedTeammateWorkspaces()

  expect(JSON.stringify(saved())).not.toContain(K)
})

const homeKey = (r: Awaited<ReturnType<typeof rig>>) =>
  personWorkspaceKey({ folderWorkspaceId: r.workspace.slice('folder:'.length), ...TEAMMATE })
