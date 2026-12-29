import { expect, it } from 'vitest'
import { mobileSessionTabsEqual } from '../../../terminal/session/inventory/mobile-terminal-records'
import { resolveMobileNativeChat } from './mobile-native-chat-eligibility'
import { storedTabChatTranscriptIdentity } from '../transcript/persistence/mobile-native-chat-transcript-store'

it('keeps a terminal transcript bound to its execution host and original provider', () => {
  const tab = {
    id: 'pane',
    type: 'terminal' as const,
    launchAgent: 'codex-third-party',
    codexProviderId: 'east',
    title: 'session',
    terminal: 'handle',
    isActive: true,
    nativeChatIdentity: {
      terminal: 'handle',
      agent: 'codex-third-party',
      codexProviderId: 'east',
      sessionId: 'thread',
      transcriptPath: null
    }
  }
  expect(resolveMobileNativeChat(tab)).toMatchObject({
    agent: 'codex-third-party',
    codexProviderId: 'east',
    sessionId: 'thread'
  })
  const other = { ...tab, codexProviderId: 'west' }
  expect(mobileSessionTabsEqual([tab], [other])).toBe(false)
  expect(resolveMobileNativeChat(other)?.sessionId).toBeNull()
  expect(resolveMobileNativeChat({ ...tab, codexProviderId: undefined })).toBeNull()
  const local = storedTabChatTranscriptIdentity('desktop', 'workspace', tab)
  const remote = storedTabChatTranscriptIdentity('desktop', 'workspace', tab, true, 'runtime:other')
  expect(local).toBeTruthy()
  expect(remote).not.toBe(local)
})
