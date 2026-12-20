import { expect, it } from 'vitest'
import { AgentHookServer } from '../../../agent-hook-server'
import { buildBody, ingestProgramStatusOsc, PANE, postHookEvent } from '../../server.test-fixtures'

it('keeps the completed Codex hook session across generic OSC reports only for its provider', async () => {
  const server = new AgentHookServer()
  let provider = 'studio-b'
  server.setCodexProviderLookup(() => provider)
  await server.start({ env: 'production' })
  try {
    const session = '01234567-89ab-4cde-8f01-23456789abcd'
    for (const payload of [
      { hook_event_name: 'UserPromptSubmit', prompt: 'Say hello' },
      { hook_event_name: 'Stop', last_assistant_message: 'Hello' }
    ]) {
      const body = buildBody({ session_id: session, turn_id: 'turn-1', ...payload })
      expect((await postHookEvent(server, body, '/hook/codex')).status).toBe(204)
    }

    ingestProgramStatusOsc(server, '\x1b]7501;state=done:app=codex\x1b\\')
    expect(server.getStatusSnapshotForPane(PANE)[0]).toMatchObject({
      agentType: 'codex-third-party',
      codexProviderId: 'studio-b',
      providerSession: { id: session },
      lastAssistantMessage: 'Hello'
    })

    provider = 'studio-a'
    ingestProgramStatusOsc(server, '\x1b]7501;state=working:app=codex\x1b\\')
    const row = server.getStatusSnapshotForPane(PANE)[0]!
    expect(row.codexProviderId).toBe('studio-a')
    expect(row.providerSession).toBeUndefined()
    expect(row.lastAssistantMessage).toBeUndefined()
  } finally {
    server.stop()
  }
})
