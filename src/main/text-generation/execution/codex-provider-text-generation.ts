import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { wslDistroForCommand } from '../../../shared/file-access/wsl-paths'
import { LOCAL_COMMIT_MESSAGE_HOST_KEY } from '../../../shared/source-control/ai/generation/commit-message-host-key'
import type { CommitMessagePlan } from '../../../shared/source-control/ai/generation/commit-message-plan'
import { codexTextProvider } from '../../../shared/source-control/ai/generation/codex-provider-text-models'
import { supportsCodexTextOptions } from '../../../shared/source-control/ai/generation/codex-provider-text-plan'
import { textGenerationFailure } from '../../../shared/text-generation/text-generation-failure-copy'
import type {
  CommitMessageGenerationTarget,
  InternalTextGenerationResult,
  SpawnSourceControlAgent,
  TextGenerationOperation
} from '../source-control-text-generation-types'
import {
  CANCELED_GENERATION_RESULT,
  runCancelableLocalGeneration
} from './source-control-generation-lanes'
import { SOURCE_CONTROL_GENERATION_TIMEOUT_MS } from './source-control-generation-limits'
import { runLocalPlanForAgent } from './source-control-local-generation'

export async function runCodexProviderTextGeneration(input: {
  params: { codexProviderHostKey?: string }
  target: CommitMessageGenerationTarget
  plan: CommitMessagePlan
  operation: TextGenerationOperation
  spawnAgent: SpawnSourceControlAgent
  shouldExecute?: () => boolean
}): Promise<InternalTextGenerationResult> {
  const { target, plan, operation, shouldExecute } = input
  const { codexProviderId, codexTextOptions } = plan
  if (
    target.kind !== 'local' ||
    target.wslDistro ||
    wslDistroForCommand(target.cwd) ||
    !target.getProviderSettings
  ) {
    return { success: false, ...textGenerationFailure('codexProviderDirectLaunch') }
  }
  if (
    (input.params.codexProviderHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY) !==
    (target.discoveryHostKey ?? LOCAL_COMMIT_MESSAGE_HOST_KEY)
  ) {
    return { success: false, ...textGenerationFailure('codexProviderWrongHost') }
  }
  const getSettings = target.getProviderSettings
  const provider = codexProviderId && codexTextProvider(getSettings(), codexProviderId)
  if (!codexProviderId || !provider) {
    return { success: false, ...textGenerationFailure('codexProviderUnavailable') }
  }
  if (!codexTextOptions || !supportsCodexTextOptions(provider, codexTextOptions)) {
    return { success: false, ...textGenerationFailure('codexProviderOptions') }
  }
  const deadline = Date.now() + SOURCE_CONTROL_GENERATION_TIMEOUT_MS
  try {
    const prepared = await runCancelableLocalGeneration(
      operation,
      target.cwd,
      async (_isCanceled, signal) => {
        const { prepareCodexTextProcess } = await import('./codex-provider-text-process')
        signal.throwIfAborted()
        return prepareCodexTextProcess({
          getSettings,
          codexProviderId,
          options: codexTextOptions,
          cwd: target.cwd,
          env: target.env,
          signal
        })
      },
      target.laneId,
      SOURCE_CONTROL_GENERATION_TIMEOUT_MS
    )
    if (!prepared) {
      return { success: false, ...textGenerationFailure('codexProviderLaunchFailed') }
    }
    if ('success' in prepared) {
      return prepared
    }
    if (shouldExecute?.() === false) {
      return CANCELED_GENERATION_RESULT
    }
    if (!prepared.current()) {
      return { success: false, ...textGenerationFailure('codexProviderUnavailable') }
    }
    return await runLocalPlanForAgent({
      agentId: THIRD_PARTY_CODEX,
      plan: {
        ...plan,
        binary: prepared.program,
        args: [...prepared.args, ...plan.args],
        policyProbeArgs: prepared.args
      },
      target: { ...target, env: prepared.env },
      probeEnv: prepared.probeEnv,
      isProviderOutputSafe: prepared.isProviderOutputSafe,
      operation,
      spawnAgent: (spawn) => {
        if (!prepared.current()) {
          throw new Error('Codex provider unavailable')
        }
        return input.spawnAgent(spawn)
      },
      shouldExecute,
      timeoutMs: Math.max(1, deadline - Date.now())
    })
  } catch {
    return { success: false, ...textGenerationFailure('codexProviderLaunchFailed') }
  }
}
