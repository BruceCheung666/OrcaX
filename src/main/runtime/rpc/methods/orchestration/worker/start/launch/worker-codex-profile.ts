import {
  isCodexProfileId,
  selectedCodexModel
} from '../../../../../../../../shared/agent-accounts/codex/codex-profiles'
import { requireCodexProfile } from '../../../../../../../codex/profiles/codex-profile-home'
import { codexProfileSecret } from '../../../../../../../codex/profiles/codex-profile-launch'
import type { OrcaRuntimeService } from '../../../../../../orca-runtime'
import { OrchestrationError } from '../../../../../../orchestration/orchestration-error'
import type { OrchestrationDb } from '../../../../../../orchestration/db/orchestration-db'
import { getRemoteDispatch } from '../../../../../../orchestration/db/remote-owned/remote-dispatch-records'
import { parseRecordedWorkerLaunchOptions } from './recorded-worker-launch-options'
import type { WorkerStartInput } from '../worker-start-input'

export async function workerCodexProfile(runtime: OrcaRuntimeService, params: WorkerStartInput) {
  const inherited = params.inheritedCodexProfileId
  const selector = params.codexProfile ?? inherited
  if (selector === undefined) {
    return undefined
  }
  if (
    params.terminal ? !inherited || params.codexProfile !== undefined : params.agent !== 'codex'
  ) {
    throw new OrchestrationError(
      'invalid_argument',
      '--codex-profile requires a new --agent codex worker.'
    )
  }
  const settings = runtime.requireStore().getSettings()
  const name = selector.toLowerCase()
  const matches = (settings.codexProfiles ?? []).filter((profile) =>
    isCodexProfileId(name) ? profile.id === name : profile.name.toLowerCase() === name
  )
  const found = matches.length === 1 ? matches[0] : undefined
  if (!found || (inherited && found.id !== inherited)) {
    throw new OrchestrationError(
      'agent_unconfigured',
      'Codex profile missing, ambiguous or changed. List this host’s choices with orcax orchestration codex-profiles.',
      { effectsApplied: false }
    )
  }
  try {
    const profile = requireCodexProfile(settings, found.id)
    const model = selectedCodexModel(profile, params.model)
    await codexProfileSecret(profile)
    return { codexProfileId: profile.id, model }
  } catch {
    throw new OrchestrationError(
      'agent_unconfigured',
      'The selected Codex profile, its credentials or the requested model is unavailable. Check the execution host’s Codex profiles.',
      { effectsApplied: false }
    )
  }
}

export function rejectProfileTerminalRetry(db: OrchestrationDb, retryOf: string): void {
  const prior = db.getWorkerDispatch(retryOf)
  const named = prior
    ? parseRecordedWorkerLaunchOptions(prior.start_options).codexProfileId
    : getRemoteDispatch(db, retryOf)?.requires_codex_profile
  if (named) {
    throw new OrchestrationError(
      'invalid_argument',
      'Retry a named Codex worker without --terminal to keep its profile.'
    )
  }
}

export function assertCodexRetryHost(
  params: { on?: string; agent?: string },
  remote: boolean
): void {
  if (Boolean(params.on) !== remote || (params.agent && params.agent !== 'codex')) {
    throw new OrchestrationError(
      'invalid_argument',
      'Retry this Codex worker on its original host and profile.'
    )
  }
}
