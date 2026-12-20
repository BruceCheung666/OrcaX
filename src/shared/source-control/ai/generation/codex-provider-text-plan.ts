import {
  CODEX_PROVIDER_EFFORTS,
  CODEX_PROVIDER_SERVICE_TIERS,
  isCodexProviderId,
  isCodexProviderModel,
  type CodexProvider
} from '../../../agent-accounts/codex/codex-providers'
import { textGenerationFailure } from '../../../text-generation/text-generation-failure-copy'
import type { CommitMessagePlanInput, CommitMessagePlanResult } from './commit-message-plan'
import { planAdditionalAgentArgs } from './commit-message-generation-options'

export type CodexTextOptions = {
  model: string
  thinkingLevel?: string
  serviceTier?: string
}

export function supportsCodexTextOptions(
  provider: CodexProvider,
  options: CodexTextOptions
): boolean {
  if (provider.model !== options.model && !provider.models.includes(options.model)) {
    return false
  }
  const caps = provider.modelCapabilities?.find((row) => row.id === options.model)
  return (
    (!options.thinkingLevel ||
      caps?.efforts?.includes(options.thinkingLevel) ||
      caps?.defaultEffort === options.thinkingLevel) &&
    (!options.serviceTier || !!caps?.serviceTiers?.includes(options.serviceTier))
  )
}

// Rebuild a small, literal argv. Forwarding arbitrary -c, wrapper or profile flags can change where credentials go.
function codexTextOptions(input: CommitMessagePlanInput): CodexTextOptions | null {
  const additional = planAdditionalAgentArgs(input.agentArgs, input.backslash)
  if (!additional.ok || input.agentCommandOverride?.trim() || input.customAgentCommand?.trim()) {
    return null
  }
  const { args } = additional
  let model = input.model
  let thinkingLevel = input.thinkingLevel
  let serviceTier: string | undefined
  for (let i = 0; i < args.length; i++) {
    const token = args[i]
    const equals = token.indexOf('=')
    const flag = equals === -1 ? token : token.slice(0, equals)
    const value = equals === -1 ? args[++i] : token.slice(equals + 1)
    if (!value) {
      return null
    }
    if (flag === '-m' || flag === '--model') {
      model = value
      continue
    }
    if (flag !== '-c' && flag !== '--config') {
      return null
    }
    const pair = /^(model|model_reasoning_effort|service_tier)=(["']?)([a-zA-Z0-9._:/+-]+)\2$/.exec(
      value
    )
    if (!pair) {
      return null
    }
    if (pair[1] === 'model') {
      model = pair[3]
    } else if (pair[1] === 'service_tier') {
      serviceTier = pair[3]
    } else {
      thinkingLevel = pair[3]
    }
  }
  if (
    !isCodexProviderModel(model) ||
    (thinkingLevel !== undefined && !CODEX_PROVIDER_EFFORTS.includes(thinkingLevel)) ||
    (serviceTier !== undefined && !CODEX_PROVIDER_SERVICE_TIERS.includes(serviceTier))
  ) {
    return null
  }
  return {
    model,
    ...(thinkingLevel ? { thinkingLevel } : {}),
    ...(serviceTier ? { serviceTier } : {})
  }
}

export function planCodexProviderTextGeneration(
  input: CommitMessagePlanInput,
  prompt: string
): CommitMessagePlanResult {
  if (!isCodexProviderId(input.codexProviderId)) {
    return { ok: false, ...textGenerationFailure('codexProviderUnavailable') }
  }
  const options = codexTextOptions(input)
  if (!options) {
    return { ok: false, ...textGenerationFailure('codexProviderArguments') }
  }
  const args = [
    'exec',
    '--ephemeral',
    '--skip-git-repo-check',
    '-s',
    'read-only',
    '-m',
    options.model,
    ...(options.thinkingLevel ? ['-c', `model_reasoning_effort=${options.thinkingLevel}`] : []),
    ...(options.serviceTier ? ['-c', `service_tier=${options.serviceTier}`] : []),
    '-c',
    'features.shell_tool=false',
    '-c',
    'features.unified_exec=false',
    '-c',
    'features.hooks=false'
  ]
  return {
    ok: true,
    localArgs: args,
    plan: {
      codexProviderId: input.codexProviderId,
      codexTextOptions: options,
      binary: 'codex',
      args,
      stdinPayload: prompt,
      label: 'Third-party Codex',
      toolFree: true
    }
  }
}
