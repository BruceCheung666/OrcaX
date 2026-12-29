import { workerStartOptions } from './worker-launch-observation'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import {
  CODEX_PROVIDER_EFFORTS,
  isCodexProviderModel
} from '#shared/agent-accounts/codex/codex-providers'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { FederatedDispatchRow } from '../../db/orchestration-records'
import {
  remoteRunLinkPinMatches,
  remoteServerPin,
  type RemoteServerPin
} from '../../db/remote-owned/remote-run-links'
import type { OrchestrationWorkerServer } from '../../federation/environment-transport'
import {
  assertWorkerProviderBinding,
  remoteWorkerCodexProviders,
  workerProviderError
} from './worker-codex-provider'

type LegacyProviderHost = Omit<RemoteServerPin, 'home_fingerprint'>
export type WorkerProviderHost = RemoteServerPin | LegacyProviderHost

export function federatedWorkerProviderHost(
  attachment: FederatedDispatchRow | undefined,
  startOptions: string
): LegacyProviderHost {
  const { pairingRevision } = workerStartOptions(startOptions)
  if (!attachment || (pairingRevision !== null && typeof pairingRevision !== 'number')) {
    throw workerProviderError('mismatch')
  }
  return {
    environment_id: attachment.environment_id,
    peer_fingerprint: attachment.peer_fingerprint,
    pairing_revision: pairingRevision
  }
}

/** Recheck the resolved destination at placement, since a name can be re-paired during a retry. */
export function assertWorkerProviderHost(
  prior: WorkerProviderHost | undefined,
  target: OrchestrationWorkerServer | undefined
): WorkerProviderHost {
  if (prior && target) {
    const current = remoteServerPin(target)
    if ('home_fingerprint' in prior && remoteRunLinkPinMatches(prior, current)) {
      return current
    }
    if (
      !('home_fingerprint' in prior) &&
      prior.environment_id === current.environment_id &&
      prior.peer_fingerprint === current.peer_fingerprint &&
      prior.pairing_revision === current.pairing_revision
    ) {
      return prior
    }
  }
  throw workerProviderError('mismatch')
}

export async function pinRemoteWorkerProvider<
  T extends {
    agent?: string
    codexProviderId?: string
    retryOf?: string
    retryProviderHost?: WorkerProviderHost
    model?: string
    effort?: string
  }
>(runtime: OrcaRuntimeService, server: OrchestrationWorkerServer, params: T): Promise<T> {
  if (params.agent !== THIRD_PARTY_CODEX) {
    assertWorkerProviderBinding(params.agent, params.codexProviderId)
    return params
  }
  if (params.retryOf) {
    assertWorkerProviderBinding(params.agent, params.codexProviderId)
    assertWorkerProviderHost(params.retryProviderHost, server)
  }
  if (params.model !== undefined && !isCodexProviderModel(params.model)) {
    throw workerProviderError('model', 'invalid_argument')
  }
  if (params.effort !== undefined && !CODEX_PROVIDER_EFFORTS.includes(params.effort)) {
    throw workerProviderError('effort', 'invalid_argument')
  }
  const available = await remoteWorkerCodexProviders(runtime, server)
  const id = params.codexProviderId ?? available.codexProviderId
  if (!id || !available.providers.some((provider) => provider.id === id)) {
    throw workerProviderError(id ? 'mismatch' : 'missing')
  }
  return { ...params, codexProviderId: id }
}
