import { expect, it } from 'vitest'
import { connectorFailureSentence } from './connector-failure-copy'

const AT = Date.UTC(2026, 11, 15, 12, 0)
const HOUR = 3_600_000
const TZ = 'America/New_York'

it('uses the supplied time zone for a usage reset and falls back to UTC for an invalid zone', () => {
  const mac = { botName: 'Scout', platform: 'darwin' }
  const lines = [
    connectorFailureSentence(
      {
        category: 'usage_limit',
        agentName: 'Claude Code',
        usageLimit: { window: 'fiveHour', resetsAt: AT + 2 * HOUR },
        timeZone: TZ
      },
      mac,
      AT
    ),
    connectorFailureSentence(
      {
        category: 'usage_limit',
        agentName: 'Codex',
        usageLimit: { window: 'weekly', resetsAt: AT + 72 * HOUR },
        timeZone: 'Not/AZone'
      },
      mac,
      AT
    )
  ]
  expect(lines[0]).toContain('9:00 AM EST')
  expect(lines[1]).toContain('Fri 12:00 PM UTC')
})

it('names the model only for per-model weekly limits', () => {
  const mac = { botName: 'Scout', platform: 'darwin' }
  const resetsAt = AT + 72 * HOUR
  expect(
    connectorFailureSentence(
      {
        category: 'usage_limit',
        agentName: 'Claude Code',
        usageLimit: { window: 'weeklyModel', resetsAt, model: 'Fable' },
        timeZone: TZ
      },
      mac,
      AT
    )
  ).toBe(
    'The bot’s owner’s Claude Code account hit its Fable limit until Fri 7:00 AM EST. Send again then.'
  )
  expect(
    connectorFailureSentence(
      {
        category: 'usage_limit',
        agentName: 'Claude Code',
        usageLimit: { window: 'weekly', resetsAt, model: 'Fable' },
        timeZone: TZ
      },
      mac,
      AT
    )
  ).toBe(
    'The bot’s owner’s Claude Code account hit its weekly limit until Fri 7:00 AM EST. Send again then.'
  )
  expect(
    connectorFailureSentence(
      {
        category: 'usage_limit',
        agentName: 'Claude Code',
        usageLimit: { window: 'weeklyModel', resetsAt },
        timeZone: TZ
      },
      mac,
      AT
    )
  ).toBe(
    'The bot’s owner’s Claude Code account hit its weekly limit until Fri 7:00 AM EST. Send again then.'
  )
})
