import { expect, it } from 'vitest'
import { THIRD_PARTY_CODEX_STRUCTURED_AGENT } from '../../../../codex/structured/launch/codex-structured-agent-definition'
import {
  projectQueuedMessageCards,
  queuedAgentSwitch
} from '../../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import { StructuredAgentRegistry } from '../../providers/structured-agent-registry'
import { claudeAndCodexDeclared } from '../../providers/testing/structured-agent-session-adapter-router.test-fixture'
import { createQueuedMessageTestRig } from './structured-agent-session-queued-message-rig.test-fixture'
import { HOST_TEST_SESSION as SESSION } from './structured-agent-session-host-test-data.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

const agent = 'codex-third-party'
const pick = (codexProviderId: string) => ({ agent, codexProviderId }) as const
const settings = {
  defaultCodexProviderId: 'a',
  codexProviders: ['a', 'b'].map((id) => ({
    id,
    enabled: true,
    name: id,
    baseUrl: 'https://example.invalid',
    model: 'same-model',
    models: ['same-model']
  }))
}

it('keeps queued Codex picks separate across providers with identical model and thread IDs and a changed default', async () => {
  const codex = claudeAndCodexDeclared().registration('codex')!
  const rig = await createQueuedMessageTestRig({
    restartable: true,
    reportsModel: 'same-model',
    hostDeps: {
      agents: new StructuredAgentRegistry([
        codex,
        { definition: THIRD_PARTY_CODEX_STRUCTURED_AGENT, adapter: codex.adapter }
      ]),
      isProviderSwitchReleased: () => true,
      codexProviderSettings: () => settings,
      resolveSwitchAccountHome: async (_agent, _record, _mode, id) =>
        id
          ? { kind: agent, codexProviderId: id }
          : { variable: 'CODEX_HOME', path: '/fixture/official' }
    }
  })
  try {
    const record = () => rig.store.getRecord(SESSION)!
    const queued = async () => {
      const page = await rig.host.history({ sessionId: SESSION, direction: 'tail' })
      if (!page.ok) {
        throw new Error('history unavailable')
      }
      return page.page.queuedMessages ?? []
    }
    const fence = () => rig.store.getConversation(SESSION)!.currentFence
    const running = await rig.workingSend({ targetSelection: pick('a') })
    expect(record().providerHandleChain.at(-1)?.handle).toMatchObject(pick('a'))
    const second = await rig.send('second', 'queue-if-active', {
      fence: fence(),
      targetSelection: pick('b')
    }).result
    const third = await rig.send('third', 'queue-if-active', {
      fence: fence(),
      targetSelection: pick('a')
    }).result
    expect(second).toMatchObject({ ok: true, value: { queued: {} } })
    expect(third).toMatchObject({ ok: true, value: { queued: {} } })
    if (!second.ok || !('queued' in second.value) || !third.ok || !('queued' in third.value)) {
      throw new Error('Expected queued provider picks')
    }
    const secondId = second.value.queued.messageId
    const thirdId = third.value.queued.messageId
    const cards = projectQueuedMessageCards(await queued(), [], {
      chatAgent: agent,
      chatCodexProviderId: 'a',
      agentWorking: true
    })
    expect(queuedAgentSwitch(cards)).toEqual({ ...pick('b'), messageId: secondId })
    expect(cards.map((card) => card.switchesToCodexProviderId)).toEqual(['b', 'a'])
    settings.defaultCodexProviderId = 'b'
    await rig.settleAccepted(running, 'one')
    await eventually(() =>
      expect(record().providerHandleChain.at(-1)?.handle).toMatchObject(pick('b'))
    )
    await eventually(async () =>
      expect((await rig.handoff(secondId))?.dispatchState).toBe('pending')
    )
    expect(record().accountHome).toEqual({ kind: agent, codexProviderId: 'b' })
    expect(await rig.handoff(thirdId)).toBeUndefined()
    await rig.settleAccepted(await rig.handoffId(secondId), 'two')
    await eventually(() =>
      expect(record().providerHandleChain.at(-1)?.handle).toMatchObject(pick('a'))
    )
    await eventually(async () =>
      expect((await rig.handoff(thirdId))?.dispatchState).toBe('pending')
    )
    await rig.settleAccepted(await rig.handoffId(thirdId), 'three')
    const official = await rig.workingSend({ fence: fence(), targetSelection: { agent: 'codex' } })
    expect(record().provider).toBe('codex')
    expect(record().codexProviderId).toBeUndefined()
    await rig.settleAccepted(official, 'four')
    const back = await rig.workingSend({ fence: fence(), targetSelection: pick('a') })
    await rig.settleAccepted(back, 'five')
    await rig.crashRestartHostFromDisk()
    expect(record()).toMatchObject({
      provider: agent,
      codexProviderId: 'a',
      accountHome: { kind: agent, codexProviderId: 'a' }
    })
  } finally {
    await rig.dispose()
  }
})
