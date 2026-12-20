import { workerStartOptions } from './worker-launch-observation'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import {
  CODEX_PROVIDER_EFFORTS,
  isCodexProviderModel
} from '../../../../../shared/agent-accounts/codex/codex-providers'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { getRemoteDispatch } from '../../db/remote-owned/remote-dispatch-records'
import {
  getRemoteRunLink,
  remoteRunLinkPinMatches,
  remoteServerPin
} from '../../db/remote-owned/remote-run-links'
import type { OrchestrationWorkerServer } from '../../federation/environment-transport'
import {
  assertWorkerProviderBinding,
  remoteWorkerCodexProviders,
  workerProviderError
} from './worker-codex-provider'

/** Resolve again at placement, since a server name can be re-paired after retry preparation. */
export function assertWorkerProviderHost(
  db: OrchestrationDb,
  retryOf: string,
  target: OrchestrationWorkerServer | undefined
): void {
  if (target) {
    const prior = getRemoteDispatch(db, retryOf)
    if (prior) {
      const link = getRemoteRunLink(db, prior.conversation_id)
      if (link && remoteRunLinkPinMatches(link, remoteServerPin(target))) {
        return
      }
    } else {
      const attachment = db.getFederatedDispatch(retryOf)
      const options = workerStartOptions(db.getWorkerDispatch(retryOf)?.start_options ?? '{}')
      if (
        attachment?.environment_id === target.environmentId &&
        attachment.peer_fingerprint === target.peerFingerprint &&
        options.pairingRevision === (target.pairingRevision ?? null)
      ) {
        return
      }
    }
  }
  throw workerProviderError('mismatch')
}

export async function pinRemoteWorkerProvider<
  T extends {
    agent?: string
    codexProviderId?: string
    retryOf?: string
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
    assertWorkerProviderHost(runtime.getOrchestrationDb(), params.retryOf, server)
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
