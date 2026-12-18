import { expect, it } from 'vitest'
import { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import { openRemoteRunLink } from '../../../../../orchestration/db/remote-owned/remote-run-links'
import {
  adoptRemoteAttempt,
  reserveRemotePlacement
} from '../../../../../orchestration/db/remote-owned/remote-placements'
import {
  prepareRemoteOwnedRetryLaunch,
  withRetryWorkerLaunchDefaults
} from './worker-retry-launch-defaults'

it('keeps a paired Codex profile bound when a queue update arrives before the start receipt', async () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const run = db.createRun({
      objective: 'Review',
      coordinatorHandle: null,
      coordinatorPaneKey: null
    })
    const link = openRemoteRunLink(db, run.id, {
      environmentId: 'server',
      name: 'Server',
      peerFingerprint: 'peer',
      homePeerFingerprint: 'home',
      pairingRevision: 1
    })
    const taskId = 'task_0123456789ab'
    const dispatchId = 'ctx_0123456789ab'
    reserveRemotePlacement(db, {
      link,
      taskId,
      requestKey: 'first',
      creator: { kind: 'system' },
      create: { spec: 'Review changes' },
      requiresCodexProfile: true
    })
    adoptRemoteAttempt(db, link, { taskId, dispatchId, agent: 'codex' })
    const retry = { retryOf: dispatchId, worktree: 'current' }
    await expect(withRetryWorkerLaunchDefaults({}, db, taskId, retry)).rejects.toMatchObject({
      code: 'invalid_argument'
    })
    const peer = await withRetryWorkerLaunchDefaults({}, db, taskId, { ...retry, on: 'server' })
    await expect(
      prepareRemoteOwnedRetryLaunch(peer, 'server', async () => false)
    ).rejects.toMatchObject({ code: 'capability_unsupported' })
  } finally {
    db.close()
  }
})
