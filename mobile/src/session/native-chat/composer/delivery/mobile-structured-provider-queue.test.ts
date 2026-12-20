import { expect, it } from 'vitest'
import { EMPTY_STRUCTURED_AGENT_SESSION } from '../../../../../../src/shared/agent-session/view/live-read/structured-agent-session-reducer'
import { parseSavedDrafts, savedDraftsValue } from '../drafts/mobile-native-chat-saved-drafts'
import { resolveMobileStructuredSendControl } from './mobile-structured-send-queue-rule'

it('keeps a queued switch between two Codex providers off the running turn after restart', () => {
  const target = {
    agent: 'codex-third-party',
    codexProviderId: 'west',
    options: { model: 'west-chat' }
  }
  const saved = parseSavedDrafts({
    chatDrafts: {
      tab: {
        text: '',
        queued: [{ text: 'go', targetSelection: target }],
        targetSelection: {
          ...target,
          pickedFromAgent: 'codex-third-party',
          pickedFromCodexProviderId: 'east'
        }
      }
    }
  })
  const restored = parseSavedDrafts(JSON.parse(JSON.stringify(savedDraftsValue(saved)))).get('tab')
  expect(restored?.targetSelection?.pickedFromCodexProviderId).toBe('east')
  const control = resolveMobileStructuredSendControl({
    agent: 'codex-third-party',
    codexProviderId: 'east',
    switchCapable: true,
    queueCapable: true,
    queueFollowUps: false,
    state: EMPTY_STRUCTURED_AGENT_SESSION,
    stopping: false,
    isWorking: true,
    isOrdinaryComposerSend: true,
    explicitTarget: restored?.queued?.[0]?.targetSelection,
    captureSelection: () => ({ options: { model: 'east-only' } })
  })
  expect(control).toEqual({
    delivery: 'queue-if-active',
    targetSelection: {
      agent: 'codex-third-party',
      codexProviderId: 'west',
      options: { model: 'west-chat' }
    }
  })
})
