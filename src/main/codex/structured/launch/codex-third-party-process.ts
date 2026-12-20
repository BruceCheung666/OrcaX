import { CodexProviderError } from '../../../../shared/agent-accounts/codex/codex-provider-errors'
import {
  resolveCodexProvider,
  type CodexProvidersSettings,
  type CodexProvider
} from '../../../../shared/agent-accounts/codex/codex-providers'
import { readCodexTopLevelModelProvider } from './codex-model-provider-config'

export function requireChatCodexProvider(
  readSettings: (() => CodexProvidersSettings) | undefined,
  codexProviderId: string,
  model?: string
): CodexProvider {
  const provider =
    codexProviderId && readSettings && resolveCodexProvider(readSettings(), codexProviderId)
  if (!provider) {
    throw new CodexProviderError('unavailable')
  }
  if (model !== undefined && model !== provider.model && !provider.models.includes(model)) {
    throw new CodexProviderError('modelUnavailable')
  }
  return provider
}

/** Resolve credentials after CLI checks and session overlays, for this spawn only. */
export async function thirdPartyCodexProcess(
  readSettings: (() => CodexProvidersSettings) | undefined,
  codexProviderId: string,
  env: NodeJS.ProcessEnv,
  workspace: string,
  model?: string
) {
  const { prepareCodexProviderLaunch } = await import('../../providers/codex-provider-runtime')
  const prepared = await prepareCodexProviderLaunch(
    readSettings?.() ?? {},
    codexProviderId,
    env,
    model,
    workspace
  )
  const selected = model ?? prepared.provider.model
  requireChatCodexProvider(readSettings, codexProviderId, selected)
  const modelProvider = readCodexTopLevelModelProvider(prepared.args.join('\n'))
  if (!modelProvider || modelProvider === 'openai') {
    throw new CodexProviderError('unsafeConfig')
  }
  return {
    args: [...prepared.args, '-m', selected],
    env: prepared.env,
    // The generic process launcher overlays process.env. Only the isolated environment should survive.
    envToDelete: [
      ...new Set([
        ...prepared.envToDelete,
        ...Object.keys(process.env).filter((key) => !Object.hasOwn(prepared.env, key))
      ])
    ],
    model: selected,
    modelProvider
  }
}
