import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { sessionTabPaneKey } from '../../../shared/remote-runtime/session-graph/session-tab-pane-key'
import type { TabListPerson } from './teammate-rules'
import { TEAMMATE_HOMES_SESSION_PARTITION } from '../../../shared/workspace-session/teammate-homes-session-partition'
import { personWorkspaceKey } from '../../../shared/workspace/identity/person-workspace-key'
import { physicalReload } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { chatTabCommandsSettled } from '../../runtime/terminal/layout/session-layout-apply.test-fixture'
import {
  C,
  O,
  OTHER,
  rig,
  sessions,
  settleTeammateRig,
  TEAMMATE,
  type Tabs
} from './teammate-tabs.test-support'
import { startTerminalsOnTheHost } from './teammate-terminals.test-support'

afterEach(settleTeammateRig)

const MATE = { accountId: TEAMMATE.accountId }

/** Everything a rig's lists and device picks hold, byte for byte, beside the owner's view. */
async function everyonesTabs(r: Awaited<ReturnType<typeof rig>>): Promise<string> {
  return JSON.stringify({
    owner: await r.ownerView(),
    mate: [await r.list('mate-desk'), await r.list('mate-phone')].map(
      ({ agentSenderAssociations: _senders, ...tabs }) => tabs
    ),
    other: await r.list('other-desk'),
    picks: r.runtime['clientSessionTabSelections'].serialize(),
    lists: r.runtime['store']?.getWorkspaceSession?.(TEAMMATE_HOMES_SESSION_PARTITION)
  })
}

it('keeps the owner’s tab when a teammate’s first call after a start opens the owner’s chat', async () => {
  const r = await rig()
  await r.reveal('owner-desk', O)

  const fresh = await rig({ opened: await physicalReload(r, { restore: false }) })
  // Before the host's tabs are restored: the owner's list must not lose O to the teammate's open.
  await fresh.reveal('mate-desk', O)
  // The teammate's call started the host's restore; the owner's list is read once it is done.
  await fresh.runtime.restoreStructuredAgentSessionTabs()
  await chatTabCommandsSettled()

  expect(await fresh.hostChats()).toEqual([O])
  expect(sessions(await fresh.list('owner-desk'))).toEqual([O])
  expect(fresh.host.isSessionTabVisible(O)).toBe(true)
  expect(fresh.mine().chats).toEqual([O])
})

it('leaves the owner’s read marks to the owner when a teammate opens and reads a chat', async () => {
  const r = await rig()
  // O came from a linked thread the owner has not opened yet: it shows as new.
  r.profile.updateFolderWorkspace(r.folderId, {
    externalConversations: [
      {
        source: 'slack',
        externalId: 'C1:1',
        sessionId: O,
        agent: 'codex',
        paneKey: O,
        createdAt: 1,
        seenAt: null
      }
    ]
  })
  const threadIsNew = () =>
    r.profile.getFolderWorkspace(r.folderId)?.externalConversations?.[0]?.seenAt === null
  const acknowledged = vi.fn()
  r.runtime.onClientEvent((event) => {
    if (event.type === 'notificationAttentionAcknowledged') {
      acknowledged()
    }
  })
  const read = (deviceId: string) =>
    r.call(deviceId, 'agentSession.acknowledgeAttention', {
      sessionId: O,
      observedCursor: { epoch: 'epoch-1', sequence: 1 }
    })

  await r.reveal('mate-desk', O)
  await read('mate-desk')
  expect(threadIsNew()).toBe(true)
  expect(acknowledged).not.toHaveBeenCalled()

  await r.reveal('owner-desk', O)
  await read('owner-desk')
  expect(threadIsNew()).toBe(false)
  expect(acknowledged).toHaveBeenCalledTimes(1)
})

it('marks the host’s unread chats only on an owner’s phone reading its own list', async () => {
  const r = await rig()
  await r.reveal('owner-desk', O)
  await r.reveal('mate-desk', O)
  const shown = (await r.list('owner-desk')).tabs.find((tab) => tab.sessionId === O)
  const paneKey = sessionTabPaneKey(
    z.looseObject({ type: z.string(), id: z.string() }).parse(shown)
  )
  const unreadIn = (frames: Tabs[]) =>
    frames.at(-1)!.tabs.flatMap((tab) => (tab.unread === true ? [tab.sessionId] : []))
  const ownersStream = await r.subscribe('owner-phone', false, undefined, 'mobile')
  const matesStream = await r.subscribe('mate-phone', false, undefined, 'mobile')
  // The owner's desktop Agents list holds O unread.
  r.runtime.setAgentListPublication({
    publishedAt: 1,
    verdicts: {
      [paneKey!]: {
        listed: true,
        status: 'done',
        unread: true,
        clearable: true,
        sortAt: 1,
        title: 'O'
      }
    }
  })
  const unread = async (deviceId: string, person?: TabListPerson) =>
    (await r.list(deviceId, undefined, person, 'mobile')).tabs.flatMap((tab) =>
      tab.unread === true ? [tab.sessionId] : []
    )

  // Live, to the owner's phone alone.
  await vi.waitFor(() => expect(unreadIn(ownersStream)).toEqual([O]))
  expect(matesStream.flatMap((frame) => unreadIn([frame]))).toEqual([])
  expect(await unread('owner-phone')).toEqual([O])
  // Watched lists go as they are; a teammate never gets the owner's marks.
  expect(
    await r.send(
      'owner-phone',
      'session.tabs.list',
      {
        worktree: `id:${r.workspace}`,
        person: MATE
      },
      'mobile'
    )
  ).toMatchObject(REFUSED)
  expect(await unread('owner-phone', 'owner')).toEqual([])
  expect(await unread('mate-phone')).toEqual([])
  expect(await unread('mate-phone', 'owner')).toEqual([])
})

type Rig = Awaited<ReturnType<typeof rig>>

/** A watched read or close of `person`'s list; refused with no list to answer from. */
const watched = (r: Rig, method: string, person: TabListPerson) =>
  r.send('mate-desk', method, {
    worktree: `id:${r.workspace}`,
    tabId: `agent-session:${O}`,
    reason: 'user',
    person
  })
const REFUSED = { ok: false, error: { message: 'unknown_tab_list_person' } }

it('refuses to read or close the list of someone the agent isn’t shared with', async () => {
  const r = await rig()
  await r.reveal('owner-desk', O)
  const owner = await r.ownerView()
  for (const method of ['session.tabs.list', 'session.tabs.close']) {
    expect(await watched(r, method, { accountId: 'usr_stranger' })).toMatchObject(REFUSED)
  }
  await chatTabCommandsSettled()
  expect(await r.ownerView()).toBe(owner)
})

it('rejects previously accepted accounts after local storage discards their grants', async () => {
  const r = await rig()
  await r.reveal('owner-desk', O)
  await r.reveal('mate-desk', C)
  const before = await everyonesTabs(r)
  for (const person of [MATE, { accountId: OTHER.accountId }]) {
    for (const method of ['session.tabs.list', 'session.tabs.close']) {
      expect(await watched(r, method, person)).toMatchObject(REFUSED)
    }
  }
  await chatTabCommandsSettled()
  expect(await everyonesTabs(r)).toBe(before)
})

it('refuses a teammate’s list in a worker’s workspace, whose one list is the host’s', async () => {
  const r = await rig({ home: 'other' })
  expect(await watched(r, 'session.tabs.list', MATE)).toMatchObject(REFUSED)
  expect(sessions(await r.list('mate-desk', undefined, 'owner'))).toEqual(
    sessions(await r.list('owner-desk'))
  )
})

it('keeps teammates scoped to their own workspace and refuses targeting another teammate or the owner', async () => {
  const r = await rig()
  startTerminalsOnTheHost(r)
  await r.reveal('owner-desk', O)
  await r.reveal('other-desk', C)
  const homeDir = r.profile.getFolderWorkspace(r.folderId)!.folderPath
  await writeFile(join(homeDir, 'notes.md'), '# hello\n')
  const ownerBefore = await r.ownerView()
  const otherBefore = sessions(await r.list('other-desk'))
  const worktree = `id:${r.workspace}`
  const otherKey = personWorkspaceKey({ folderWorkspaceId: r.folderId, ...OTHER })

  for (const target of [{ accountId: OTHER.accountId }, 'owner' as const]) {
    expect(
      await r.send('mate-desk', 'session.tabs.createTerminal', { worktree, person: target })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.openFile', {
        worktree,
        person: target,
        relativePath: 'notes.md'
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.setTabProps', {
        worktree,
        person: target,
        tabId: `agent-session:${C}`,
        customTitle: 'Hijacked'
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.move', {
        worktree,
        person: target,
        kind: 'reorder',
        tabId: `agent-session:${C}`,
        targetGroupId: 'g-1',
        tabOrder: [`agent-session:${C}`]
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.activate', {
        worktree,
        person: target,
        tabId: `agent-session:${C}`,
        navigation: 'caller'
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.updatePaneLayout', {
        worktree,
        person: target,
        tabId: `agent-session:${C}`,
        root: null
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(
      await r.send('mate-desk', 'session.tabs.movePaneToNewTab', {
        worktree,
        person: target,
        sourceTabId: 'tab-1',
        targetTabId: 'tab-2',
        leafId: 'leaf-1'
      })
    ).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  }

  // Also refuse raw `id:person:...` smuggling without `params.person`.
  expect(
    await r.send('mate-desk', 'session.tabs.setTabProps', {
      worktree: `id:${otherKey}`,
      tabId: `agent-session:${C}`,
      customTitle: 'Smuggled'
    })
  ).toMatchObject({ ok: false, error: { code: 'forbidden' } })

  await chatTabCommandsSettled()
  expect(await r.ownerView()).toBe(ownerBefore)
  expect(sessions(await r.list('other-desk'))).toEqual(otherBefore)
})
