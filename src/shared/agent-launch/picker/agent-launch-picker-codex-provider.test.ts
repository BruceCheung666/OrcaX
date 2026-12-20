import { expect, it } from 'vitest'
import {
  agentPickerDraft,
  agentPickerFreshLaunchInputs,
  type AgentPickerEntry
} from './agent-launch-picker'
import { agentPickerEntryOptions, agentPickerModels } from './agent-launch-picker-catalog'
import {
  agentPickerDestinationReady,
  agentPickerDraftMatches,
  excludingCodexProvider,
  selectedCodexProviderEntry,
  withCodexProvider
} from './agent-launch-picker-codex-provider'

it('keeps a provider pick pinned across model edits, host default changes and quota exclusion', () => {
  const entry: AgentPickerEntry = {
    agent: 'codex-third-party',
    label: 'Third-party Codex',
    rows: [{ kind: 'chat', agent: 'codex-third-party', executionHostId: 'runtime:one' }],
    surfaces: ['terminal', 'chat'],
    defaultSurface: 'chat',
    terminal: { permissionMode: 'ask' },
    structured: {},
    catalog: { origin: 'unknown' }
  }
  const providers = [
    {
      id: 'a',
      name: 'A',
      enabled: true,
      baseUrl: 'https://a.invalid',
      model: 'shared',
      models: ['a-only']
    },
    {
      id: 'b',
      name: 'B',
      enabled: true,
      baseUrl: 'https://b.invalid',
      model: 'shared',
      models: ['b-only'],
      modelCapabilities: [
        {
          id: 'shared',
          efforts: ['high'],
          defaultEffort: 'high',
          serviceTiers: ['priority', 'flex']
        }
      ]
    }
  ]
  const a = withCodexProvider(entry, { codexProviders: providers, defaultCodexProviderId: 'a' })
  const b = selectedCodexProviderEntry(a, 'b')
  const draft = { ...agentPickerDraft(b), choices: { model: 'shared' } }
  expect(agentPickerDraftMatches(a, draft)).toBe(false)
  expect(agentPickerModels(b).map((row) => row.id)).toEqual(['shared', 'b-only'])
  expect(agentPickerEntryOptions(b, 'shared', 'chat').map((row) => row.id)).toEqual([
    'effort',
    'serviceTier'
  ])
  expect(b.terminal.permissionMode).toBe('ask')
  const launch = agentPickerFreshLaunchInputs(
    draft,
    { surface: 'chat', executionHostId: 'runtime:one' },
    b
  )
  expect(launch.codexProviderId).toBe('b')
  expect(launch.chatSessionOptions ?? launch.sessionOptions).toEqual({
    model: 'shared',
    effort: 'high'
  })
  expect(
    agentPickerFreshLaunchInputs(
      { ...draft, surface: 'terminal' },
      { surface: 'terminal', executionHostId: 'runtime:one' },
      b
    ).codexProviderId
  ).toBe('b')
  const unavailable = withCodexProvider(b, {
    codexProviders: [providers[0]!],
    defaultCodexProviderId: 'a'
  })
  expect(unavailable.codexProviderId).toBe('b')
  expect(agentPickerDestinationReady(unavailable)).toBe(false)
  expect(agentPickerModels(unavailable)).toEqual([])
  const afterLimit = excludingCodexProvider(a, 'a')
  expect(agentPickerDestinationReady(afterLimit)).toBe(false)
  expect(agentPickerDestinationReady(selectedCodexProviderEntry(afterLimit, 'b'))).toBe(true)
  const newDefault = excludingCodexProvider(
    {
      ...a,
      defaultCodexProviderId: 'b',
      structured: { model: 'shared', options: { effort: 'low', serviceTier: 'priority' } }
    },
    'a'
  )
  expect(newDefault.codexProviderId).toBe('b')
  expect(newDefault.structured).toEqual({ model: 'shared' })
})
