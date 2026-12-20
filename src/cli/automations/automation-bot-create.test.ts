import { describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime/client'
import { applyBotAgentSetupEdit, editedBotTarget, getBotTargetFlags } from './automation-bot-create'

describe('applyBotAgentSetupEdit', () => {
  it('keeps the saved Codex provider on a model edit and drops its launch choices on a provider switch', () => {
    const base = {
      agent: 'codex-third-party',
      codexProviderId: 'alpha',
      launch: { model: 'model-a', options: { effort: 'high' } }
    } as const
    expect(applyBotAgentSetupEdit(base, { kind: 'set', model: 'model-b' })).toEqual({
      agent: 'codex-third-party',
      codexProviderId: 'alpha',
      launch: { model: 'model-b', options: { effort: 'high' } }
    })
    expect(
      applyBotAgentSetupEdit(base, {
        kind: 'set',
        agent: 'codex-third-party',
        codexProviderId: 'beta'
      })
    ).toEqual({ agent: 'codex-third-party', codexProviderId: 'beta' })
    expect(applyBotAgentSetupEdit(base, { kind: 'set', agent: 'codex' })).toEqual({
      agent: 'codex'
    })
  })

  it('removes the provider of new runs only when explicitly retargeting to a chat', () => {
    const bot = {
      botId: 'docs',
      runsIn: 'new',
      resultsTo: 'chat',
      agentSetup: { agent: 'codex-third-party', codexProviderId: 'alpha' }
    } as const
    expect(editedBotTarget({ bot }, { resultsTo: 'none' })?.agentSetup).toEqual({
      agent: 'codex-third-party',
      codexProviderId: 'alpha'
    })
    expect(editedBotTarget({ bot }, { runsIn: 'chat' })).toEqual({
      botId: 'docs',
      runsIn: 'chat',
      resultsTo: 'chat'
    })
    expect(() =>
      editedBotTarget(
        { bot },
        { runsIn: 'chat' },
        {
          kind: 'set',
          agent: 'codex-third-party',
          codexProviderId: 'beta'
        }
      )
    ).toThrow()
  })

  it('refuses a Pi model without its provider, which Pi chats cannot select', () => {
    for (const [base, edit] of [
      [{ agent: 'pi' }, { kind: 'set', model: 'gpt-6.2-sol' }],
      [{ agent: 'claude' }, { kind: 'set', agent: 'pi', model: 'gpt-6.2-sol' }],
      [
        { agent: 'pi', launch: { model: 'gpt-6.2-sol' } },
        { kind: 'set', effort: 'high' }
      ]
    ] as const) {
      expect(() => applyBotAgentSetupEdit(base, edit)).toThrow(/provider\/id/)
    }
    expect(
      applyBotAgentSetupEdit({ agent: 'pi' }, { kind: 'set', model: 'openai-codex/gpt-6.2-sol' })
    ).toEqual({ agent: 'pi', launch: { model: 'openai-codex/gpt-6.2-sol' } })
  })
})

describe('getBotTargetFlags', () => {
  it('rejects empty --runs-in and --results-to instead of falling back to defaults', async () => {
    const call = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getBotTargetFlags only calls client.call.
    const client = { call } as unknown as RuntimeClient

    await expect(
      getBotTargetFlags(
        new Map<string, string | boolean>([
          ['bot', 'ops-bot'],
          ['runs-in', '']
        ]),
        client,
        undefined,
        { dtstart: 0 }
      )
    ).rejects.toThrow('--runs-in must be new, chat or chat:<id>')

    await expect(
      getBotTargetFlags(
        new Map<string, string | boolean>([
          ['bot', 'ops-bot'],
          ['results-to', '']
        ]),
        client,
        undefined,
        { dtstart: 0 }
      )
    ).rejects.toThrow('--results-to must be chat, owner or none')

    expect(call).not.toHaveBeenCalled()
  })

  it('parses --results-to owner and rejects connector-qualified owner targets', async () => {
    const call = vi.fn(async () => ({
      result: {
        bots: [{ id: 'bot-1', name: 'ops-bot', agent: 'claude' }],
        webhooks: false,
        threadReplies: false
      }
    }))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getBotTargetFlags only calls client.call.
    const client = { call } as unknown as RuntimeClient

    const resolved = await getBotTargetFlags(
      new Map<string, string | boolean>([
        ['bot', 'ops-bot'],
        ['results-to', 'owner']
      ]),
      client,
      undefined,
      { dtstart: 0 }
    )
    expect(resolved?.target.resultsTo).toBe('owner')

    await expect(
      getBotTargetFlags(
        new Map<string, string | boolean>([
          ['bot', 'ops-bot'],
          ['results-to', 'owner:feishu']
        ]),
        client,
        undefined,
        { dtstart: 0 }
      )
    ).rejects.toThrow('--results-to must be chat, owner or none')
  })

  it('keeps default runsIn and resultsTo when --runs-in and --results-to are omitted', async () => {
    const call = vi.fn(async () => ({
      result: {
        bots: [{ id: 'bot-1', name: 'ops-bot', agent: 'claude' }],
        webhooks: false,
        threadReplies: false
      }
    }))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getBotTargetFlags only calls client.call.
    const client = { call } as unknown as RuntimeClient

    const resolved = await getBotTargetFlags(
      new Map<string, string | boolean>([['bot', 'ops-bot']]),
      client,
      undefined,
      { dtstart: 0 }
    )

    expect(resolved?.target).toEqual({ botId: 'bot-1', runsIn: 'new', resultsTo: 'chat' })
  })
})
