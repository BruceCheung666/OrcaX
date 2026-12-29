import { expect, it } from 'vitest'
import { terminalSendIntent } from './mobile-native-chat-send'

it('refuses a replayed offline message after the terminal has changed providers', () => {
  const queued = {
    id: 'm1',
    images: [],
    files: [],
    skills: [],
    skillOrigin: null,
    targetSelection: { agent: 'codex-third-party' as const, codexProviderId: 'west' }
  }
  expect(terminalSendIntent('codex-third-party', 'east', { queued })).toBeNull()
  expect(terminalSendIntent('codex', undefined, { queued })).toBeNull()
  expect(terminalSendIntent('codex-third-party', 'west', { queued })).toEqual({ queued })
})
