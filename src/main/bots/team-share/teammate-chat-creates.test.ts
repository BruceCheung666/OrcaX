import { afterEach, expect, it } from 'vitest'
import { OWNER_ACTS_FOR, type BotRequestAsker } from '../../../shared/bots/bot-acts-for'
import { startBotSession } from '../bot-chat-session'
import { runtimeBotConversations } from '../bot-conversations'
import { ConnectorAsker } from '../../../shared/connector-asker-contract'
import { readBotConversationActsFor } from '../bot-conversation-acts-for'
import { savedIds } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { bot, hostChatsOf, sessionCreator, startWorker } from './home-worker-start.test-support'
import { openTerminal, startTerminalsOnTheHost } from './teammate-terminals.test-support'
import { O, rig, settleTeammateRig, stubUserData, TEAMMATE } from './teammate-tabs.test-support'

afterEach(settleTeammateRig)

const SLACK_OUTSIDER: BotRequestAsker = {
  kind: 'person',
  source: 'slack',
  userId: 'U-outsider',
  workspaceId: null,
  role: null
}

// Old data: chats from before Orca stamped whom a Home chat acts for. Every build that let a
// teammate create one stamped theirs, so an unrecorded Home chat is the owner's.
it('lands the workers of the owner’s unrecorded Home chats in his tabs', async () => {
  const r = await rig()
  await r.reveal('owner-desk', O)
  stubUserData()
  // A Slack or GitHub thread's chat, as a wake starts it: background, its asker not yet recorded.
  const thread = await startBotSession(r.runtime, bot(r), { background: true })
  expect(readBotConversationActsFor(r.runtime, O)).toBeUndefined()

  const fromOld = (await startWorker(r, sessionCreator(O))).sessionId
  const fromThread = (await startWorker(r, sessionCreator(thread))).sessionId

  expect(await r.hostChats()).toEqual([O, fromOld, fromThread])
  expect(savedIds(r)).toEqual([O, fromOld, fromThread])
  expect([fromOld, fromThread].map((id) => r.host.isSessionTabVisible(id))).toEqual([true, true])
  expect(r.mine().chats).toEqual([])
})

it('keeps the owner’s workers in the owner’s tabs: from his Home Chat, elsewhere, unshared', async () => {
  const r = await rig({ home: 'other' })
  stubUserData()
  const ownerChat = await startBotSession(r.runtime, bot(r), {
    actsFor: { actsFor: [...OWNER_ACTS_FOR] }
  })
  const fromHome = (await startWorker(r, sessionCreator(ownerChat), r.home)).sessionId
  const elsewhere = (await startWorker(r, sessionCreator(O))).sessionId
  const unstarted = (await startWorker(r, { kind: 'system' })).sessionId
  startTerminalsOnTheHost(r)
  const ownerTerminal = await openTerminal(r, 'owner-desk')
  const fromTerminal = (
    await startWorker(r, { kind: 'terminal', handle: ownerTerminal.terminal }, r.home)
  ).sessionId
  // The owner's Home Chat from before Orca recorded whom a chat acts for.
  r.profile.saveBot({ ...bot(r), chatSessionId: O })
  const fromHomeChat = (await startWorker(r, sessionCreator(O), r.home)).sessionId

  expect(await hostChatsOf(r, r.home)).toEqual([ownerChat, fromHome, fromTerminal, fromHomeChat])
  expect(await hostChatsOf(r, r.workspace)).toEqual([elsewhere, unstarted])
  expect(r.mine().chats).toEqual([])
  for (const id of [ownerChat, fromHome, elsewhere, unstarted, fromTerminal, fromHomeChat]) {
    expect(r.host.isSessionTabVisible(id)).toBe(true)
  }

  // An agent shared with no one has one list, the owner's: a worker no chat started stays there.
  r.profile.saveBot({ ...bot(r), shares: [] })
  const unshared = (await startWorker(r, { kind: 'system' }, r.home)).sessionId
  expect(await hostChatsOf(r, r.home)).toContain(unshared)
  expect(r.host.isSessionTabVisible(unshared)).toBe(true)
})

it('opens the bot’s answers to outsiders in the owner’s tabs, as before', async () => {
  const r = await rig()
  stubUserData()

  const unknown = await startBotSession(r.runtime, bot(r), {
    actsFor: { actsFor: [{ kind: 'unknown' }] }
  })
  const outsider = await startBotSession(r.runtime, bot(r), {
    actsFor: { actsFor: [SLACK_OUTSIDER] }
  })

  expect(await r.hostChats()).toEqual([unknown, outsider])
  expect(r.mine().chats).toEqual([])
  expect([unknown, outsider].map((id) => r.host.isSessionTabVisible(id))).toEqual([true, true])
})

it('does not give a connector app a linked account or an unnamed delivery owner access', async () => {
  const r = await rig()
  const bots = runtimeBotConversations(r.runtime)
  const app = (
    await bots.open(
      { kind: 'bot', botId: TEAMMATE.botId },
      {
        key: { source: 'slack', externalId: 'T1:C1:B-app' },
        asker: ConnectorAsker.parse({
          userId: 'B-app',
          role: 'member',
          place: { kind: 'public_channel', id: 'C1' },
          text: 'deploy',
          context: [],
          app: true,
          viaAccount: TEAMMATE.accountId
        })
      }
    )
  ).sessionId
  expect(readBotConversationActsFor(r.runtime, app)?.actsFor).toEqual([
    expect.not.objectContaining({ viaAccount: expect.anything() })
  ])
  const unnamed = (
    await bots.open(
      { kind: 'bot', botId: TEAMMATE.botId },
      { key: { source: 'slack', externalId: 'T1:C1:none' } }
    )
  ).sessionId
  const memory = (
    await bots.open(
      { kind: 'bot', botId: TEAMMATE.botId },
      { key: { source: 'slack', externalId: 'T1:C1:memory' }, memorySource: 'channel-digest' }
    )
  ).sessionId
  expect(readBotConversationActsFor(r.runtime, unnamed)?.actsFor).toEqual([{ kind: 'unknown' }])
  expect(readBotConversationActsFor(r.runtime, memory)?.actsFor).toEqual([...OWNER_ACTS_FOR])
})
