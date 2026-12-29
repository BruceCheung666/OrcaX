import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { agentJournalItemKey } from '#shared/agent-session/journal/agent-session-journal-item-key'
import { resolveStructuredAgentSessionForkIntent } from '../../native-chat/agent-session-wire/acquisition/structured-agent-session-fork-intent'
import { setStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  createQueuedMessageTestRig,
  type QueuedMessageTestRig
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_LOCATION,
  HOST_TEST_NOW,
  HOST_TEST_THREAD,
  hostTestOperationId
} from '../../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { journalSqlReads } from '../../native-chat/agent-session-journal/journal-sql-reads'
import {
  readTestHostJournal,
  readTestJournalItems
} from '../../native-chat/agent-session-journal/chat-reads/journal-observation.test-support'
import { mailboxLayoutStore } from '../orchestration/mailbox/terminal-pointer/orchestration-mailbox-layout-store.test-fixture'
import { LOCAL_CLI_RPC_CALLER } from '../rpc/callers/rpc-caller-identity'
import { createOrchestrationRpcHarness } from '../rpc/methods/orchestration/rpc-test-harness'
import { CHAT, liveTurn, writeTurn } from './agent-conversation-send-wait-turns.test-fixture'
import { forkAgentConversation } from './agent-conversation-fork'

const harness = createOrchestrationRpcHarness()
let rig: QueuedMessageTestRig | undefined
let directory: string | undefined
afterEach(async () => {
  setStructuredAgentSessionHost(null)
  await rig?.dispose()
  rig = undefined
  harness.cleanup()
  if (directory) {
    rmSync(directory, { recursive: true, force: true })
  }
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function start() {
  vi.useFakeTimers({ toFake: ['Date'], now: HOST_TEST_NOW })
  const path = mkdtempSync(join(tmpdir(), 'orca-agent-fork-'))
  directory = path
  const location = { ...HOST_TEST_LOCATION, workspaceKind: 'folder' as const }
  const current = await createQueuedMessageTestRig({
    sessionId: CHAT,
    location,
    restartable: true,
    attach: {
      accountHome: { variable: 'CODEX_HOME', path },
      options: { model: 'gpt-5', effort: 'high' }
    },
    hostDeps: { resolveWorkspacePath: async () => path },
    wrapAdapter: (adapter) => ({
      ...adapter,
      copyConversation: async () => ({ sessionId: randomUUID() })
    })
  })
  rig = current
  setStructuredAgentSessionHost(current.host)
  const { runtime } = harness.setup(false, mailboxLayoutStore(), join(path, 'orchestration.sqlite'))
  vi.spyOn(runtime.parts.bots.records, 'list').mockReturnValue([])
  vi.spyOn(runtime.parts.host, 'openAgentSessionRecordStore').mockResolvedValue(current.store)
  vi.spyOn(runtime.parts.catalog, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
    id: location.workspaceId,
    path,
    connectionId: null,
    repo: null,
    folderWorkspace: null
  })
  vi.spyOn(runtime.parts.chatHost, 'getStructuredAgentSessionCreateSupport').mockResolvedValue({
    supported: true
  })
  vi.spyOn(runtime.parts.chatHost, 'resolveStructuredAgentSessionCreateIntent').mockImplementation(
    async (input) => {
      if (!input.forkFrom) {
        throw new Error('Expected a fork')
      }
      return resolveStructuredAgentSessionForkIntent({
        ...input,
        forkFrom: input.forkFrom,
        host: current.host,
        location
      })
    }
  )
  vi.spyOn(runtime.parts.chats, 'publishStructuredAgentSessionTab').mockResolvedValue(undefined)
  const ctx = { runtime, caller: LOCAL_CLI_RPC_CALLER }
  return { current, ctx, path }
}

async function reply(
  current: QueuedMessageTestRig,
  turnId: string,
  text: string,
  outcome: 'success' | 'failure' = 'success'
) {
  const id = await liveTurn(current, turnId)
  const identity = { provider: 'codex' as const, threadId: HOST_TEST_THREAD, turnId, ordinal: 1 }
  current
    .providerEvents()
    .appendItem(
      identity,
      { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] },
      { turnScope: { kind: 'turn', turnItemId: agentJournalItemKey({ ...identity, ordinal: 0 }) } }
    )
  await writeTurn(current, id, turnId, 'completed', outcome)
  return agentJournalItemKey(identity)
}

it('copies only the requested history and journals one opening turn across concurrent and repeated forks', async () => {
  const { current, ctx } = await start()
  const first = await reply(current, 'first', 'Earlier answer')
  const second = await reply(current, 'second', 'Latest answer')
  const { host, store } = current
  const parent = await readTestHostJournal(host, CHAT)
  const source = store.requireWritableRecord(CHAT)
  const read = await host.reads.agentReadPage(CHAT, 20)
  expect(read.entries.filter((e) => e.kind === 'message' && e.role === 'assistant')).toMatchObject([
    { itemId: first },
    { itemId: second }
  ])
  const latest = await forkAgentConversation(ctx, { id: CHAT, operationId: hostTestOperationId() })
  if (latest.outcome.kind !== 'structured') {
    throw new Error('Expected a chat')
  }
  const tip = latest.outcome.sessionId
  expect(tip).not.toBe(CHAT)
  expect(store.requireWritableRecord(tip)).toMatchObject({
    forkedFrom: { sessionId: CHAT, itemId: second },
    provider: 'codex',
    location: source.location,
    accountHome: source.accountHome,
    options: source.options
  })
  const tipJournal = await readTestHostJournal(host, tip)
  expect(JSON.stringify(tipJournal.items)).toContain('Latest answer')
  const request = {
    id: `orca_session_id:${CHAT}`,
    throughItemId: first,
    prompt: 'Only on the child',
    operationId: hostTestOperationId()
  }
  const [fork, joined] = await Promise.all([
    forkAgentConversation(ctx, request),
    forkAgentConversation(ctx, request)
  ])
  expect(joined).toEqual(fork)
  expect(await forkAgentConversation(ctx, request)).toEqual(fork)
  if (fork.outcome.kind !== 'structured') {
    throw new Error('Expected a chat')
  }
  const child = fork.outcome.sessionId
  expect([CHAT, tip]).not.toContain(child)
  expect(store.requireWritableRecord(child).forkedFrom).toMatchObject({
    sessionId: CHAT,
    itemId: first
  })
  expect(fork.prompt).toMatchObject({ outcome: 'journaled' })
  // Read the committed rows directly while the child's opening send acquires its provider.
  const items = await readTestJournalItems({
    reads: journalSqlReads(host.deps.journalDatabase.readers, child)
  })
  const messages = items.flatMap(({ body }) =>
    body.kind === 'message'
      ? body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
      : []
  )
  expect(messages).toContain('Earlier answer')
  expect(messages).not.toContain('Latest answer')
  expect(messages.filter((text) => text === 'Only on the child')).toHaveLength(1)
  expect(await readTestHostJournal(host, CHAT)).toEqual(parent)
  expect(store.requireWritableRecord(CHAT)).toEqual(source)
  await expect(
    forkAgentConversation(ctx, { ...request, prompt: 'different' })
  ).rejects.toMatchObject({ code: 'agent_session_operation_conflict' })
})

it('skips an unsuccessful partial reply without treating its terminal as the previous tip', async () => {
  const { current, ctx } = await start()
  const first = await reply(current, 'first', 'Finished')
  const failed = await reply(current, 'failed', 'Partial', 'failure')
  const { entries } = await current.host.reads.agentReadPage(CHAT, 20)
  const replies = entries.filter((entry) => entry.kind === 'message' && entry.role === 'assistant')
  expect(replies.at(-1)).not.toHaveProperty('itemId')
  const fork = await forkAgentConversation(ctx, { id: CHAT, operationId: hostTestOperationId() })
  if (fork.outcome.kind !== 'structured') {
    throw new Error('Expected a chat')
  }
  expect(current.store.requireWritableRecord(fork.outcome.sessionId).forkedFrom?.itemId).toBe(first)
  await expect(
    forkAgentConversation(ctx, {
      id: CHAT,
      operationId: hostTestOperationId(),
      throughItemId: failed
    })
  ).rejects.toMatchObject({ code: 'agent_fork_unavailable' })
  await expect(
    forkAgentConversation(ctx, {
      id: CHAT,
      operationId: hostTestOperationId(),
      surface: 'terminal'
    })
  ).rejects.toMatchObject({ code: 'agent_fork_unavailable' })
})

it('refuses a missing boundary, a terminal cut and a source with an open turn', async () => {
  const { current, ctx } = await start()
  const first = await reply(current, 'first', 'Answer')
  await expect(
    forkAgentConversation(ctx, {
      id: CHAT,
      operationId: hostTestOperationId(),
      throughItemId: 'not-in-this-chat'
    })
  ).rejects.toMatchObject({ code: 'agent_fork_unavailable' })
  await expect(
    forkAgentConversation(ctx, {
      id: CHAT,
      operationId: hostTestOperationId(),
      surface: 'terminal',
      throughItemId: first
    })
  ).rejects.toMatchObject({ code: 'agent_terminal_unsupported' })
  await liveTurn(current, 'open')
  await expect(
    forkAgentConversation(ctx, {
      id: CHAT,
      operationId: hostTestOperationId(),
      throughItemId: first
    })
  ).rejects.toThrow('busy')
})

it('hands a quoted task once to the new terminal, outside the native fork command', async () => {
  const { ctx, current, path } = await start()
  await reply(current, 'first', 'Answer')
  const folder = join(path, 'sessions', '2026', '12', '26')
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(folder, `rollout-2026-12-26T11-11-11-${HOST_TEST_THREAD}.jsonl`),
    `${JSON.stringify({ type: 'session_meta', payload: { id: HOST_TEST_THREAD, cwd: path } })}\n`
  )
  const lines: string[] = []
  const input: { handle: string; text: string }[] = []
  vi.spyOn(ctx.runtime, 'prepareAiVaultSessionResume').mockResolvedValue({
    useRealCodexHome: false
  })
  vi.spyOn(ctx.runtime.parts.launches, 'createTerminal').mockImplementation(
    async (_worktree, options) => {
      options?.onBeforeProviderSpawn?.()
      options?.onPtySpawnDispatched?.()
      lines.push(options?.command ?? '')
      return {
        handle: 'term_child',
        launchAgent: options?.launchAgent,
        worktreeId: HOST_TEST_LOCATION.workspaceId,
        title: null
      }
    }
  )
  vi.spyOn(ctx.runtime.parts.startupPrompts, 'deliverStartupFollowup').mockImplementation(
    async (handle, followup) => {
      input.push({ handle, text: followup.prompt })
      return true
    }
  )
  const prompt = 'literal "$HOME" $(echo pretend)\nsecond line'
  const request = {
    id: CHAT,
    operationId: hostTestOperationId(),
    surface: 'terminal' as const,
    prompt
  }
  const result = await forkAgentConversation(ctx, request)
  expect(result).toMatchObject({
    outcome: { kind: 'terminal', handle: 'term_child' },
    prompt: { outcome: 'handed-to-terminal' }
  })
  expect(await forkAgentConversation(ctx, request)).toEqual(result)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toContain('fork')
  expect(lines[0]).toContain(HOST_TEST_THREAD)
  expect(lines[0]).not.toContain('pretend')
  expect(lines[0]).not.toMatch(/(?:^|[\s'"])resume(?:[\s'"]|$)/)
  expect(lines[0]).toContain('gpt-5')
  expect(lines[0]).toContain('model_reasoning_effort=high')
  expect(input).toEqual([{ handle: 'term_child', text: prompt }])
})
