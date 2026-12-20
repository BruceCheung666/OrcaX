import { expect, it } from 'vitest'
import {
  isDictationCleanupOn,
  resolveDictationCleanupDestination
} from '../../../speech/dictation/dictation-cleanup'
import { ResolvedSourceControlAiGenerationParams } from '../../../rpc-contract/source-control/git-params'
import {
  resolveSourceControlAiForOperation,
  type SourceControlAiSettingsInput
} from '../source-control-ai-operation-resolution'
import {
  bindSourceControlLaunchRecipe,
  resolveSourceControlLaunchAgentScope
} from '../source-control-launch-agent-selection'
import { resolveSourceControlActionRecipe } from '../source-control-ai-operation-policy'
import { saveSourceControlActionRecipe } from '../settings/source-control-ai-recipe-save'
import { getDefaultSourceControlAiSettings } from '../settings/source-control-ai-settings'
import { saveSourceControlAiActionModelChoice } from '../settings/source-control-ai-action-model-choice'
import { projectSourceControlAiToLegacyCommitMessageAi } from '../settings/source-control-ai-legacy-projection'
import { mergeLegacyCommitMessageAiIntoSourceControlAi } from '../settings/source-control-ai-legacy-reconciliation'
import { supportsCodexTextOptions } from './codex-provider-text-plan'
import {
  canonicalSourceControlActionSelection,
  pickSourceControlActionAgent,
  selectSourceControlActionRecipe
} from '../recipes/source-control-action-selection'
import { planCommitMessageGeneration } from './commit-message-plan'

const agentId = 'codex-third-party'
const providers = ['east', 'west'].map((id) => ({
  id,
  name: id,
  enabled: true,
  baseUrl: `https://${id}.example/v1`,
  model: 'fast',
  models: ['deep'],
  modelCapabilities: [
    { id: 'deep', efforts: ['low', 'high'], defaultEffort: 'low', serviceTiers: ['priority'] }
  ]
}))
const settings: SourceControlAiSettingsInput = {
  codexProviders: providers,
  defaultCodexProviderId: 'west',
  disabledTuiAgents: ['codex']
}
const recipe = { agentId, codexProviderId: 'east', commandInputTemplate: '{basePrompt}' } as const

it('round-trips a pinned recipe and its own model and effort independently of the host default and other catalogs', () => {
  const saved = saveSourceControlActionRecipe({
    target: { type: 'global' },
    settings,
    actionId: 'commitMessage',
    recipe
  })
  if (!('sourceControlAi' in saved)) {
    throw new Error('Missing global settings')
  }
  let sourceControlAi = saved.sourceControlAi
  for (const change of [
    { field: 'model', value: 'deep' },
    { field: 'effort', modelId: 'deep', value: 'high' }
  ] as const) {
    const next = saveSourceControlAiActionModelChoice({
      settings: { sourceControlAi },
      target: { type: 'global' },
      actionId: 'commitMessage',
      agentId,
      codexProviderId: 'east',
      change,
      hostKeys: ['runtime:other']
    })
    if (!('sourceControlAi' in next)) {
      throw new Error('Missing model choice')
    }
    sourceControlAi = next.sourceControlAi
  }
  const legacy = projectSourceControlAiToLegacyCommitMessageAi(sourceControlAi)
  const current = mergeLegacyCommitMessageAiIntoSourceControlAi(sourceControlAi, legacy)
  const operation = 'commitMessage'
  const input = { operation, settings: { ...settings, sourceControlAi: current } } as const
  expect(resolveSourceControlAiForOperation(input)).toMatchObject({
    ok: true,
    value: { params: { agentId, codexProviderId: 'east', model: 'deep', thinkingLevel: 'high' } }
  })
  expect(
    resolveSourceControlAiForOperation({ ...input, discoveryHostKey: 'runtime:other' })
  ).toMatchObject({ ok: false, errorCode: 'codexProviderWrongHost' })
  const repo = {
    sourceControlAi: { actionOverrides: { commitMessage: { ...recipe, codexProviderId: 'west' } } }
  }
  expect(resolveSourceControlAiForOperation({ ...input, repo })).toMatchObject({
    ok: true,
    value: { params: { agentId, codexProviderId: 'west', model: 'fast' } }
  })
  for (const id of [undefined, 'removed']) {
    const repo = {
      sourceControlAi: { actionOverrides: { commitMessage: { ...recipe, codexProviderId: id } } }
    }
    expect(resolveSourceControlAiForOperation({ ...input, repo })).toMatchObject({
      ok: false,
      errorCode: 'codexProviderUnavailable'
    })
  }
})

it('keeps provider selection in the repository owner scope and refuses a stale recovery destination', () => {
  const saved = saveSourceControlActionRecipe({
    target: { type: 'repo', repoId: 'demo' },
    settings,
    actionId: 'pullRequest',
    recipe: { ...recipe, codexProviderHostKey: 'runtime:remote' }
  })
  if (!('update' in saved)) {
    throw new Error('Missing repository override')
  }
  const repo = { sourceControlAi: saved.update.sourceControlAi ?? undefined }
  expect(repo.sourceControlAi?.actionOverrides?.pullRequest).toEqual(recipe)
  expect(
    resolveSourceControlAiForOperation({
      settings,
      repo,
      operation: 'pullRequest',
      discoveryHostKey: 'runtime:remote'
    })
  ).toMatchObject({
    ok: true,
    value: { params: { agentId, codexProviderId: 'east', codexProviderHostKey: 'runtime:remote' } }
  })
  const sourceControlAi = { ...getDefaultSourceControlAiSettings(), actions: { fixChecks: recipe } }
  const savedChecks = resolveSourceControlActionRecipe({
    settings: { sourceControlAi },
    actionId: 'fixChecks'
  })
  expect(bindSourceControlLaunchRecipe(savedChecks, agentId, settings, 'runtime:remote')).toBeNull()
  expect(
    bindSourceControlLaunchRecipe(
      savedChecks,
      agentId,
      { ...settings, codexProviders: [providers[1]] },
      'local'
    )
  ).toBeNull()
  expect(bindSourceControlLaunchRecipe(savedChecks, agentId, settings, 'local')).toMatchObject({
    agentId,
    codexProviderId: 'east'
  })
})

it('keeps CLI arguments and launch settings on the original provider even with matching IDs or models', () => {
  const configured = {
    ...recipe,
    agentArgs: '-m deep',
    launchPreferences: { agentId, model: 'deep', options: { effort: 'high' } }
  } as const
  const sourceControlAi = {
    ...getDefaultSourceControlAiSettings(),
    actions: { branchName: configured, fixChecks: configured }
  }
  const selected = { ...settings, sourceControlAi }
  const repo = {
    executionHostId: 'runtime:other' as const,
    sourceControlAi: { actionOverrides: { branchName: recipe, fixChecks: recipe } }
  }
  const branch = resolveSourceControlAiForOperation({
    settings: selected,
    repo,
    operation: 'branchName',
    discoveryHostKey: 'runtime:other'
  })
  if (!branch.ok) {
    throw new Error(branch.error)
  }
  expect(branch.value.params).toMatchObject({
    agentId,
    codexProviderId: 'east',
    model: 'fast',
    codexProviderHostKey: 'runtime:other'
  })
  expect(branch.value.params.agentArgs).toBeUndefined()
  const recovered = resolveSourceControlActionRecipe({
    settings: selected,
    repo,
    actionId: 'fixChecks'
  })
  const scope = resolveSourceControlLaunchAgentScope({
    settings: selected,
    repo,
    actionId: 'fixChecks',
    hostKey: 'runtime:other'
  })
  expect(scope.overridesGlobalAgent).toBe(true)
  expect(scope.globalCodexProviderId).toBeUndefined()
  expect(scope.effectiveCodexProviderId).toBe('east')
  expect(recovered.agentArgs).toBeUndefined()
  expect(recovered.launchPreferences).toBeUndefined()
  const switched = pickSourceControlActionAgent(
    canonicalSourceControlActionSelection(configured),
    agentId,
    agentId,
    undefined,
    'west'
  )
  expect(selectSourceControlActionRecipe(switched).launchPreferences).toBeUndefined()
  expect(switched.current.codexProviderId).toBe('west')
  const closed = resolveSourceControlAiForOperation({
    settings: { ...selected, disabledTuiAgents: [agentId] },
    operation: 'branchName'
  })
  expect(closed.ok).toBe(false)
})

it('does not reuse dictation consent when a provider or its endpoint changes', () => {
  const input = { ...settings, defaultTuiAgent: agentId } as const
  const destination = resolveDictationCleanupDestination(input)
  const voice = { aiCleanup: true, aiCleanupConsentAgent: destination?.consentKey }
  expect(isDictationCleanupOn({ ...input, voice })).toBe(true)
  expect(isDictationCleanupOn({ ...input, voice, defaultCodexProviderId: 'east' })).toBe(false)
  expect(
    isDictationCleanupOn({
      ...input,
      voice,
      codexProviders: [{ ...providers[1], baseUrl: 'https://other.example/v1' }]
    })
  ).toBe(false)
})

it('rejects missing or mixed destinations and flags that could redirect provider credentials', () => {
  const params = { ...recipe, model: 'deep', thinkingLevel: 'high' }
  expect(ResolvedSourceControlAiGenerationParams.parse(params)).toEqual(params)
  expect(
    ResolvedSourceControlAiGenerationParams.safeParse({ ...params, codexProviderId: undefined })
      .success
  ).toBe(false)
  expect(
    ResolvedSourceControlAiGenerationParams.safeParse({ ...params, agentId: 'codex' }).success
  ).toBe(false)
  for (const agentArgs of [
    '-c model_provider=other',
    '--profile personal',
    '--dangerously-bypass-approvals-and-sandbox',
    '-c service_tier=invalid'
  ]) {
    expect(planCommitMessageGeneration({ ...params, agentArgs }, 'private input')).toMatchObject({
      ok: false,
      errorCode: 'codexProviderArguments'
    })
  }
  const plan = planCommitMessageGeneration(
    { ...params, agentArgs: '-c service_tier=priority' },
    'private input'
  )
  if (!plan.ok) {
    throw new Error(plan.error)
  }
  expect(supportsCodexTextOptions(providers[0], plan.plan.codexTextOptions!)).toBe(true)
  expect(
    supportsCodexTextOptions(
      { ...providers[0], modelCapabilities: [] },
      plan.plan.codexTextOptions!
    )
  ).toBe(false)
  expect(plan.plan.stdinPayload).toBe('private input')
  expect(plan.plan.args).not.toContain('private input')
  expect(plan.plan.codexTextOptions).toEqual({
    model: 'deep',
    thinkingLevel: 'high',
    serviceTier: 'priority'
  })
})
