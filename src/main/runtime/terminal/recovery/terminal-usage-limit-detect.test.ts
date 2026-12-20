import { expect, it } from 'vitest'
import {
  detectCodexTerminalUsageLimit,
  detectTerminalUsageLimit
} from './terminal-usage-limit-detect'
import { makeRow, NOW } from './terminal-usage-limit.test-fixture'

it('never applies a provider quota to an official account even when process recognition says codex', () => {
  const official = makeRow({
    agentType: 'codex',
    mainAgent: {
      state: 'done',
      outcome: 'failure',
      stateStartedAt: NOW - 1000,
      failure: { error: 'usage_limit_exceeded', resetsAt: NOW + 3600000 }
    }
  })
  expect(detectTerminalUsageLimit(official, NOW)).toEqual({
    provider: 'codex',
    limit: { resetsAt: NOW + 3600000 }
  })
  expect(detectTerminalUsageLimit({ ...official, codexProviderId: 'blue' }, NOW)).toBeNull()
  expect(
    detectCodexTerminalUsageLimit({ ...official, agentType: 'codex-third-party' }, NOW)
  ).toBeNull()
})
