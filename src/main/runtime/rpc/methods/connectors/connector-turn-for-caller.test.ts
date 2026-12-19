import { describe, expect, it, vi } from 'vitest'
import { OWNER_ACTS_FOR } from '../../../../../shared/bots/bot-acts-for'
import { botTurnFor } from '../../../../bots/bot-turn-for'
import { needsOrchestrationCallerResolution } from '../../orchestration/callers/orchestration-session-caller'

vi.mock('../orchestration/messaging/bot-recipient', () => ({
  readBotTurn: async () => ({ turn: { askers: [...OWNER_ACTS_FOR] }, conversation: null })
}))

const CHAT = '55555555-5555-4555-8555-555555555555'
const OTHER_CHAT = '66666666-6666-4666-8666-666666666666'

describe('whom a bot turn acts for, by who asks', () => {
  it('only trusts the host and the verified session whose turn it is', async () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the turn reader is faked above.
    const host = { getOrchestrationDb: () => ({}) } as unknown as Parameters<typeof botTurnFor>[0]
    expect(await botTurnFor(host, CHAT, 'host')).toBe('owner')
    expect(await botTurnFor(host, CHAT, { verifiedSessionId: CHAT })).toBe('owner')
    expect(await botTurnFor(host, CHAT, { verifiedSessionId: OTHER_CHAT })).toBe('none')
    expect(await botTurnFor(host, CHAT, { verifiedSessionId: undefined })).toBe('none')
  })

  it('verifies session evidence for a reply and its wake place', () => {
    for (const method of ['connector.reply', 'connector.wakeReplyPlace']) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: admission reads only the method and its evidence.
      const request = {
        id: 'r1',
        method,
        params: { sessionId: CHAT },
        orchestrationCompatibilityEvidence: { agentSessionId: CHAT }
      } as unknown as Parameters<typeof needsOrchestrationCallerResolution>[0]
      expect(needsOrchestrationCallerResolution(request, undefined)).toBe(true)
    }
  })
})
