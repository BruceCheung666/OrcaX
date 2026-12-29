// @vitest-environment happy-dom

import { expect, it } from 'vitest'
import { structuredAgentSessionSendWire } from '#shared/agent-session/requests/structured-agent-session-send-delivery'
import { parseStoredNativeChatComposerDraft } from '../../../../../store/native-chat/drafts/native-chat-composer-draft-storage'
import {
  resolveHarnessSwitchCurrent,
  sendableTargetSelection
} from './native-chat-harness-switch-rpc'

it('restores a queued provider change only on its original host and source provider', () => {
  const stored = {
    text: 'follow up',
    images: [],
    savedAt: 1,
    targetSelection: {
      agent: 'codex-third-party',
      codexProviderId: 'b',
      options: { model: 'shared', effort: 'high', serviceTier: 'priority' },
      pickedFromAgent: 'codex-third-party',
      pickedFromCodexProviderId: 'a',
      pickedOnHost: 'runtime:one'
    }
  }
  const picked = parseStoredNativeChatComposerDraft(stored)?.targetSelection
  expect(picked).toEqual(stored.targetSelection)
  const state = {
    activeAgent: 'codex-third-party',
    activeCodexProviderId: 'a',
    hostId: 'runtime:one' as const,
    activeOptimistic: null,
    picked,
    stagedTargetSupported: false,
    stagedTargetSelection: undefined
  }
  const restored = resolveHarnessSwitchCurrent(state)
  expect(restored).toEqual(stored.targetSelection)
  expect(resolveHarnessSwitchCurrent({ ...state, hostId: 'runtime:two' })).toBeUndefined()
  expect(
    parseStoredNativeChatComposerDraft({
      ...stored,
      targetSelection: { ...stored.targetSelection, pickedOnHost: undefined }
    })?.targetSelection
  ).toBeUndefined()
  expect(resolveHarnessSwitchCurrent({ ...state, activeCodexProviderId: 'c' })).toBeUndefined()
  expect(resolveHarnessSwitchCurrent({ ...state, activeCodexProviderId: 'b' })).toBeUndefined()
  expect(
    structuredAgentSessionSendWire({
      requested: undefined,
      queueSupported: true,
      currentAgent: 'codex-third-party',
      currentCodexProviderId: 'a',
      targetSelection: sendableTargetSelection(restored!)
    })
  ).toEqual({
    delivery: 'queue-if-active',
    targetSelection: {
      agent: 'codex-third-party',
      codexProviderId: 'b',
      options: { model: 'shared', effort: 'high', serviceTier: 'priority' }
    }
  })
  expect(
    parseStoredNativeChatComposerDraft({
      ...stored,
      targetSelection: { ...stored.targetSelection, codexProviderId: undefined }
    })?.targetSelection
  ).toBeUndefined()
})
