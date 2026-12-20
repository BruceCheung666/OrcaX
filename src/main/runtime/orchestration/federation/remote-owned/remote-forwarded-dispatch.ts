import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { OrchestrationDb } from '../../db/orchestration-db'
import { runLifecycleWriteTransaction } from '../../db/lifecycle-write-transaction-runner'
import { getRemoteDispatch } from '../../db/remote-owned/remote-dispatch-records'
import { adoptRemoteAttempt } from '../../db/remote-owned/remote-placements'
import { getOpenRemoteRunLink, type RemoteRunLinkRow } from '../../db/remote-owned/remote-run-links'
import { assertWorkerOutputProvider } from '../../workers/launch/recorded-worker-launch'
import {
  assertWorkerProviderBinding,
  requireWorkerProviderCapability
} from '../../workers/launch/worker-codex-provider'
import { verifiedWorkerProviderReceipt } from '../../workers/launch/worker-launch-observation'
import { answeredWorktreeId, stringField } from './remote-owned-answers'

export type RemoteSubject = { link: RemoteRunLinkRow; dispatchId?: string; questionId?: string }

export async function forwardedWorkerProvider(
  runtime: OrcaRuntimeService,
  subject: RemoteSubject,
  method: string
): Promise<string | undefined> {
  if (
    !subject.dispatchId ||
    (method !== 'orchestration.workerRead' && method !== 'orchestration.send')
  ) {
    return undefined
  }
  const record = getRemoteDispatch(runtime.getOrchestrationDb(), subject.dispatchId)
  const id = record?.codex_provider_id ?? undefined
  assertWorkerProviderBinding(record?.agent, id)
  // A send to a finished worker can start it again on the peer.
  if (id && method === 'orchestration.send') {
    const server = await runtime.resolveOrchestrationWorkerServer(subject.link.environment_id)
    await requireWorkerProviderCapability(runtime, server)
  }
  return id
}

/** A Dispatch the server's answer names (a follow-up it started for the subject) is its; record it
 *  so commands about it route there and it lists under the subject's chat. One the queue recorded
 *  first (an older server's, or a background-wait follow-up) gets what it is missing. */
export function recordForwardedWorkerAnswer(
  db: OrchestrationDb,
  subject: RemoteSubject,
  method: string,
  expected: string | undefined,
  answer: unknown
): unknown {
  if (method === 'orchestration.workerRead') {
    assertWorkerOutputProvider(expected, answer)
    return answer
  }
  const named: Record<string, unknown> = answer && typeof answer === 'object' ? { ...answer } : {}
  const dispatchId = stringField(named, 'dispatchId')
  const taskId = stringField(named, 'taskId')
  if (!dispatchId || !taskId) {
    return answer
  }
  const id = expected ?? stringField(named, 'codexProviderId')
  const receipt = id ? verifiedWorkerProviderReceipt(id, answer) : answer
  const seen = {
    taskId,
    dispatchId,
    worktreeId: answeredWorktreeId(answer),
    ...(id ? { agent: THIRD_PARTY_CODEX, codexProviderId: id } : {})
  }
  const created = runLifecycleWriteTransaction(db.db, 'seed_remote_dispatch', () => {
    const open = getOpenRemoteRunLink(db, subject.link.conversation_id)
    const isNew = open !== undefined && !getRemoteDispatch(db, dispatchId)
    if (open) {
      adoptRemoteAttempt(db, open, { ...seen, earlierDispatchId: subject.dispatchId })
    }
    return isNew
  })
  if (created) {
    db.crewChanges.notify()
  }
  return receipt
}
