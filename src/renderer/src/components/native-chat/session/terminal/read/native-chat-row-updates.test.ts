import { expect, it } from 'vitest'
import { createNativeChatTranscriptRetention } from '../../../../../../../shared/native-chat/transcript/messages/native-chat-transcript-retention'
import { resolveNativeChatSession } from '../../../pane/routing/native-chat-pane-resolution'
import { formatNativeChatSourceKey } from './native-chat-row-updates'

it('retains a reconnecting transcript only for the same Codex provider on the same host', () => {
  const source = (codexProviderId?: string, runtimeEnvironmentId = 'one') => {
    const resolution = resolveNativeChatSession({
      paneKey: 'tab:leaf',
      ptyId: 'pty',
      launchAgent: 'codex-third-party',
      agentStatusEntry: {
        paneKey: 'tab:leaf',
        state: 'waiting',
        updatedAt: 1,
        stateStartedAt: 1,
        stateHistory: [],
        prompt: '',
        agentType: codexProviderId ? 'codex-third-party' : 'codex',
        codexProviderId,
        providerSession: { key: 'session_id', id: 'shared' }
      }
    })
    expect(resolution?.agent).toBe('codex-third-party')
    return formatNativeChatSourceKey({ ...resolution!, runtimeEnvironmentId })
  }
  const retention = createNativeChatTranscriptRetention()
  retention.capture(source('a'), [
    {
      id: 'a-only',
      role: 'user',
      blocks: [{ type: 'text', text: 'A' }],
      timestamp: 1,
      source: 'transcript'
    }
  ])
  const reconnect = (identity: string) =>
    retention.visible({ identity, settled: false, messages: [] }).map((message) => message.id)
  expect(reconnect(source('a'))).toEqual(['a-only'])
  expect(reconnect(source('b'))).toEqual([])
  expect(reconnect(source('a', 'two'))).toEqual([])
  expect(reconnect(source())).toEqual([])
})
