import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import {
  ORCHESTRATION_WORKER_TRANSCRIPT_METHOD,
  type OrchestrationWorkerTranscript,
  type OrchestrationWorkerTranscriptResult
} from '#shared/orchestration/workers/orchestration-worker-transcript'
import { WorkerTranscriptParams } from '#shared/rpc-contract/orchestration/orchestration-params'
import type { OrchestrationDb } from '../../../../orchestration/db/orchestration-db'
import {
  readWorkerResumeSession,
  resolveWorkerLineage
} from '../../../../orchestration/db/dispatch-context/worker-follow-up-lineage'
import { defineOrchestrationMethod } from '../access/orchestration-method-access'
import { recordedWorkerProviderMatches } from '../../../../orchestration/workers/launch/recorded-worker-launch'

/** The log of the conversation the worker's terminal last reported, when it ran on this computer. */
export async function readWorkerTranscript(
  db: OrchestrationDb | null,
  dispatchId: string
): Promise<OrchestrationWorkerTranscript | null> {
  const resource = db ? resolveWorkerLineage(db, dispatchId)?.resource : undefined
  const session = readWorkerResumeSession(resource)
  const path = session?.providerSession.transcriptPath
  // An SSH-captured path names a file on that host, which this one cannot read.
  if (
    !session ||
    !path ||
    session.captureHostId !== LOCAL_EXECUTION_HOST_ID ||
    !recordedWorkerProviderMatches(
      db?.workerDispatches.getWorkerDispatch(dispatchId)?.start_options,
      session
    )
  ) {
    return null
  }
  if (!session.codexProviderId) {
    return { agent: session.agent, path }
  }
  const { resolveSessionFilePath } =
    await import('../../../../../native-chat/session-file-resolver')
  const verified = await resolveSessionFilePath(session.agent, session.providerSession.id, {
    codexProviderId: session.codexProviderId,
    transcriptPath: path,
    includeCompressedCodex: true
  })
  return verified
    ? { agent: session.agent, codexProviderId: session.codexProviderId, path: verified }
    : null
}

export const ORCHESTRATION_WORKER_TRANSCRIPT_METHODS = [
  defineOrchestrationMethod({
    name: ORCHESTRATION_WORKER_TRANSCRIPT_METHOD,
    // This computer's own log: a paired server's path names a file there, never one here.
    access: { kind: 'localOnly', targets: { dispatch: 'dispatch' } },
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: WorkerTranscriptParams,
    // Read only: opening a worker whose terminal is gone shows what it did, never restarts it.
    handler: async (params, { runtime }): Promise<OrchestrationWorkerTranscriptResult> => ({
      transcript: await readWorkerTranscript(
        runtime.parts.orchestration.getOrchestrationDb(),
        params.dispatch
      )
    })
  })
]
