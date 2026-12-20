import {
  createAutomation,
  updateAutomation,
  listAutomations
} from './automation-definition-operations'
import { automationProviderAvailable } from '../../automations/automation-agent-destination'
import { assertBotRunDestination } from '../../bots/bot-agent-destination'
import { expect, it } from 'vitest'
import type { Automation } from '../../../shared/automations/automation-definition'
import { getDefaultPersistedState } from '../../../shared/orca-profiles/constants'
import { createAutomationRun, type AutomationRunOperations } from './automation-run-operations'

const slot = Date.parse('2026-11-30T09:30:00Z')

const automation: Automation = {
  id: 'a1',
  name: 'Every half hour',
  prompt: 'Check',
  precheck: null,
  agentId: 'claude',
  projectId: 'r1',
  executionTargetType: 'local',
  executionTargetId: 'local',
  schedulerOwner: 'local_host_service',
  workspaceMode: 'existing',
  workspaceId: 'r1::wt1',
  baseBranch: null,
  reuseSession: false,
  rrule: '*/30 * * * *',
  dtstart: slot,
  timezone: 'UTC',
  timezoneExplicit: true,
  enabled: true,
  nextRunAt: slot,
  missedRunPolicy: 'run_once_within_grace',
  missedRunGraceMinutes: 720,
  createdAt: slot,
  updatedAt: slot
}

it('keeps a scheduled run distinct from a Run Now row at the same timestamp', () => {
  const operations: AutomationRunOperations = {
    state: getDefaultPersistedState('/home/test'),
    flush: () => {},
    recordManualRun: () => {},
    getWorkspaceDisplayName: () => null
  }

  const manual = createAutomationRun(operations, automation, slot, 'manual')
  const scheduled = createAutomationRun(operations, automation, slot, 'scheduled')

  expect(scheduled.id).not.toBe(manual.id)
  expect(scheduled.trigger).toBe('scheduled')
  expect(createAutomationRun(operations, automation, slot, 'scheduled').id).toBe(scheduled.id)
})

function providerOperations() {
  const state = getDefaultPersistedState('/home/test')
  state.settings.codexProviders = ['one', 'two'].map((id) => ({
    id,
    name: id,
    enabled: true,
    baseUrl: 'https://example.test',
    model: id,
    models: [id]
  }))
  state.settings.defaultCodexProviderId = 'one'
  const operations = {
    state,
    providers: state.settings.codexProviders,
    storageAuthority: 'desktop' as const,
    flush: () => {},
    recordCreated: () => {},
    recordManualRun: () => {},
    getWorkspaceDisplayName: () => null
  }
  return operations
}

it('clears the previous model and arguments only when a project automation changes destination', () => {
  const operations = providerOperations()
  const stored = {
    ...automation,
    agentId: 'codex-third-party' as const,
    codexProviderId: 'one',
    launchPreferences: { model: 'one', options: { effort: 'high' } },
    agentArgs: '--model one'
  }
  operations.state.automations = [stored]
  const rename = updateAutomation(operations, stored.id, { name: 'Renamed' })
  expect(rename.launchPreferences).toEqual({ model: 'one', options: { effort: 'high' } })
  const rebound = updateAutomation(operations, stored.id, { codexProviderId: 'two' })
  expect(rebound.codexProviderId).toBe('two')
  expect(rebound.launchPreferences).toBeUndefined()
  expect(rebound.agentArgs).toBeUndefined()
  expect(
    updateAutomation(operations, stored.id, { agentId: 'codex' }).codexProviderId
  ).toBeUndefined()
})

it('pins the host default on create and refuses to replay a scheduled run into a different provider', () => {
  const operations = providerOperations()
  const { state } = operations
  const agent = 'codex-third-party' as const
  const target = { botId: 'bot1', runsIn: 'new' as const, resultsTo: 'none' as const }
  const created = createAutomation(operations, {
    name: 'Check docs',
    prompt: 'Check',
    agentId: agent,
    projectId: '',
    workspaceMode: 'existing',
    workspaceId: 'folder:docs',
    timezone: 'UTC',
    dtstart: slot,
    rrule: '*/30 * * * *',
    bot: { ...target, agentSetup: { agent, launch: { model: 'one' } } }
  })
  state.settings.defaultCodexProviderId = 'two'
  const edited = updateAutomation(operations, created.id, { name: 'Check rules' })
  expect(edited.codexProviderId).toBe('one')
  expect(listAutomations(state)[0].bot?.agentSetup).toEqual({
    agent,
    codexProviderId: 'one',
    launch: { model: 'one' }
  })
  const run = createAutomationRun(operations, edited, slot, 'scheduled')
  expect(run.codexProviderId).toBe('one')
  expect(() =>
    assertBotRunDestination({ provider: agent, codexProviderId: 'two' }, run, state.settings)
  ).toThrow()
  expect(() => assertBotRunDestination({ provider: 'codex' }, run, state.settings)).toThrow()
  operations.providers[0].enabled = false
  expect(automationProviderAvailable(state.settings, edited)).toBe(false)
  expect(() => updateAutomation(operations, created.id, { name: 'No fallback' })).toThrow()
  expect(() =>
    assertBotRunDestination({ provider: agent, codexProviderId: 'one' }, run, state.settings)
  ).toThrow()
  const repaired = updateAutomation(operations, created.id, {
    codexProviderId: 'two',
    bot: { ...target, agentSetup: { agent, codexProviderId: 'two' } }
  })
  expect(repaired.codexProviderId).toBe('two')
  expect(createAutomationRun(operations, repaired, slot, 'scheduled').codexProviderId).toBe('one')
  expect(createAutomationRun(operations, repaired, slot, 'manual').codexProviderId).toBe('two')
})
