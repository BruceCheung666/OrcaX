import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { RemoteDispatchIdentity } from '../../db/remote-owned/remote-dispatch-identity'
import type { RemoteDispatchRow } from '../../db/remote-owned/remote-dispatch-records'
import type { RemoteRunLinkRow } from '../../db/remote-owned/remote-run-links'
import { assertWorkerOutputProvider } from '../../workers/launch/recorded-worker-launch'
import {
  assertWorkerProviderBinding,
  requireWorkerProviderCapability
} from '../../workers/launch/worker-codex-provider'
import { verifiedWorkerProviderReceipt } from '../../workers/launch/worker-launch-observation'
import { answeredWorktreeId, stringField } from './remote-owned-answers'

export type RemoteSubject = {
  link: RemoteRunLinkRow
  dispatchId?: string
  record?: RemoteDispatchRow
  questionId?: string
}

export async function forwardedWorkerProvider(
  runtime: OrcaRuntimeService,
  record: RemoteDispatchRow | undefined,
  method: string
): Promise<string | undefined> {
  const id = record?.codex_provider_id ?? undefined
  assertWorkerProviderBinding(record?.agent, id)
  // A send to a finished worker can start it again on the peer.
  if (record && id && method === 'orchestration.send') {
    const server = await runtime.parts.orchestration.resolveOrchestrationWorkerServer(
      record.environment_id
    )
    await requireWorkerProviderCapability(runtime, server)
  }
  return id
}

export function parseForwardedWorkerAnswer(
  method: string,
  expected: string | undefined,
  answer: unknown
): { receipt: unknown; dispatch?: RemoteDispatchIdentity } {
  if (method === 'orchestration.workerRead') {
    assertWorkerOutputProvider(expected, answer)
    return { receipt: answer }
  }
  const named: Record<string, unknown> = answer && typeof answer === 'object' ? { ...answer } : {}
  const dispatchId = stringField(named, 'dispatchId')
  const taskId = stringField(named, 'taskId')
  if (!dispatchId || !taskId) {
    return { receipt: answer }
  }
  const id = expected ?? stringField(named, 'codexProviderId')
  const receipt = id ? verifiedWorkerProviderReceipt(id, answer) : answer
  const dispatch = {
    taskId,
    dispatchId,
    worktreeId: answeredWorktreeId(answer),
    ...(id ? { agent: THIRD_PARTY_CODEX, codexProviderId: id } : {})
  }
  return { receipt, dispatch }
}
