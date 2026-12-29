import { expect, it, vi } from 'vitest'
import '../../../../../orchestration/db/contract-constants'
import '../../../../../orchestration/db/messages/mailbox-routing-page'
import '../../../../../orchestration/db/dispatch-row-writer'
import '../../../../../orchestration/db/attempt-outcome-projection'
import { createWorkerReleaseFixture, isStartReceipt } from '../release/worker-release.test-fixture'
import { OrchestrationDb } from '../../../../../orchestration/db/orchestration-db'
import { openRemoteRunLink } from '../../../../../orchestration/db/remote-owned/remote-run-links'
import {
  recordRemoteStart,
  reserveRemotePlacement
} from '../../../../../orchestration/db/remote-owned/remote-placements'
import { withRetryWorkerLaunchDefaults } from './worker-retry-launch-defaults'

it('pins the first provider across default changes and refuses a disabled or replaced destination', async () => {
  const { db, runtime, activeRunId, call } = createWorkerReleaseFixture()
  const callStart = (options: Record<string, unknown>) => call('orchestration.workerStart', options)
  try {
    const original = {
      id: 'alpha',
      name: 'Alpha',
      enabled: true,
      baseUrl: 'https://alpha.example/v1',
      model: 'alpha-reasoning',
      models: ['alpha-reasoning'],
      modelCapabilities: [{ id: 'alpha-reasoning', efforts: ['high'], defaultEffort: 'high' }]
    }
    const settings = {
      defaultCodexProviderId: 'alpha',
      codexProviders: [original, { ...original, id: 'beta', name: 'Beta' }],
      disabledTuiAgents: ['codex']
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only getSettings is used by this worker's launch.
    vi.spyOn(runtime.parts.host, 'requireStore').mockReturnValue({
      getSettings: () => settings
    } as never)
    vi.mocked(runtime.parts.launches.createTerminal).mockImplementation(
      async (_target, options) => ({
        handle: 'term_worker',
        worktreeId: 'repo::worktree',
        title: 'worker',
        launchAgent: options?.startupAgent,
        codexProviderId: options?.codexProviderId
      })
    )
    const task = db.tasks.createTask({ spec: 'Retry a provider-bound worker', runId: activeRunId })
    const first = await callStart({ task: task.id, from: 'term_coord', agent: 'codex-third-party' })
    if (!isStartReceipt(first) || first.state !== 'ready') {
      throw new Error('expected a ready worker')
    }
    db.workerReports.settleWorkerReport({
      taskId: task.id,
      dispatchId: first.dispatchId,
      outcome: 'failed',
      result: 'attempt failed'
    })
    await call('orchestration.workerRelease', { dispatch: first.dispatchId })
    settings.defaultCodexProviderId = 'beta'
    const retry = { task: task.id, from: 'term_coord', retryOf: first.dispatchId }
    await expect(callStart({ ...retry, agent: 'codex' })).rejects.toMatchObject({
      code: 'agent_unconfigured'
    })
    await expect(
      callStart({ ...retry, agent: 'codex-third-party', codexProviderId: 'beta' })
    ).rejects.toMatchObject({ code: 'agent_unconfigured' })
    const originalOptions = db.workerDispatches.getWorkerDispatch(first.dispatchId)!.start_options
    const update = db.db.prepare(
      'UPDATE worker_dispatches SET start_options = ? WHERE dispatch_id = ?'
    )
    update.run('{"agent":"codex-third-party"}', first.dispatchId)
    await expect(callStart(retry)).rejects.toMatchObject({ code: 'agent_unconfigured' })
    update.run(originalOptions, first.dispatchId)
    original.enabled = false
    await expect(callStart(retry)).rejects.toMatchObject({ code: 'agent_unconfigured' })
    original.enabled = true
    const retried = await callStart(retry)
    expect(retried).toMatchObject({
      state: 'ready',
      codexProviderId: 'alpha',
      launch: {
        effective: {
          agent: 'codex-third-party',
          codexProviderId: 'alpha',
          model: 'alpha-reasoning',
          effort: 'high'
        }
      }
    })
    if (!isStartReceipt(retried)) {
      throw new Error('expected retry receipt')
    }
    const stored: unknown = JSON.parse(
      db.workerDispatches.getWorkerDispatch(retried.dispatchId)?.start_options ?? '{}'
    )
    expect(stored).toMatchObject({ agent: 'codex-third-party', codexProviderId: 'alpha' })
  } finally {
    db.close()
    vi.restoreAllMocks()
  }
})

it('rejects an identically named server after its pairing changes even when the workspace is explicit', async () => {
  const db = new OrchestrationDb(':memory:')
  const host = {
    environmentId: 'host_a',
    name: 'studio',
    peerFingerprint: 'peer_a',
    homePeerFingerprint: 'home_a',
    pairingRevision: 1
  }
  try {
    const run = db.runs.createRun({
      objective: 'Worker placement',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: null
    })
    const link = openRemoteRunLink(db, run.id, host)
    const { task } = reserveRemotePlacement(db, {
      link,
      taskId: 'task_0123456789ab',
      requestKey: 'req_worker',
      creator: { kind: 'terminal', handle: 'term_coord' },
      create: { spec: 'Execute remotely' }
    })
    recordRemoteStart(db, {
      conversationId: link.conversation_id,
      taskId: task.id,
      dispatchId: 'ctx_remote',
      requestKey: 'req_worker',
      agent: 'codex-third-party',
      codexProviderId: 'alpha',
      failure: 'interrupted'
    })
    const retry = () =>
      withRetryWorkerLaunchDefaults(
        {
          parts: {
            orchestration: { resolveOrchestrationWorkerServer: async () => host },
            workers: { resolveOrchestrationAgentLauncher: () => undefined }
          }
        },
        db,
        task.id,
        { on: 'studio', worktree: 'id:workspace', retryOf: 'ctx_remote' }
      )
    await expect(retry()).resolves.toMatchObject({
      agent: 'codex-third-party',
      codexProviderId: 'alpha'
    })
    host.pairingRevision = 2
    await expect(retry()).resolves.toMatchObject({ codexProviderId: 'alpha' })
    host.homePeerFingerprint = 'home_b'
    await expect(retry()).rejects.toMatchObject({ code: 'agent_unconfigured' })
  } finally {
    db.close()
  }
})
