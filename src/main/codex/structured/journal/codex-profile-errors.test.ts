import { expect, it } from 'vitest'
import type { AgentJournalStatusItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import { createCodexJournalTranslator } from './codex-structured-journal-translation'

it('keeps echoed credentials out of Codex profile retries and authentication failures', () => {
  const rows: AgentJournalStatusItem[] = []
  const journal = createCodexJournalTranslator({
    account: () => 'profile',
    primaryThreadId: () => 'main',
    sink: {
      appendItem: (_identity, body) => {
        if (body.kind === 'status') {
          rows.push(body)
        }
        return { accepted: true }
      },
      appendTombstone: () => ({ accepted: true }),
      publish: () => {}
    }
  })
  for (const willRetry of [true, false]) {
    journal.handle({
      type: 'notification',
      sessionId: 'session',
      threadId: 'main',
      method: 'error',
      params: {
        turnId: 'turn',
        willRetry,
        error: {
          message: 'Invalid key test-secret',
          additionalDetails: 'Bearer test-secret',
          codexErrorInfo: { httpConnectionFailed: { httpStatusCode: 401 } }
        }
      }
    })
  }
  expect(rows.map((row) => row.failure?.kind)).toEqual([
    'providerRetrying',
    'codexProfileUnavailable'
  ])
  expect(JSON.stringify(rows)).not.toContain('test-secret')
})
