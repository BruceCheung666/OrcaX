import { WorkerCodexProvidersParams } from '../../../../../../shared/rpc-contract/orchestration/orchestration-worker-start-params'
import { THIRD_PARTY_CODEX } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import {
  localWorkerCodexProviders,
  remoteWorkerCodexProviders
} from '../../../../orchestration/workers/launch/worker-codex-provider'
import { defineOrchestrationMethod } from '../access/orchestration-method-access'

export const ORCHESTRATION_WORKER_CODEX_PROVIDER_METHODS = [
  defineOrchestrationMethod({
    name: 'orchestration.workerCodexProviders',
    access: { kind: 'reads', server: 'on', targets: {} },
    requires: ['accounts'],
    permission: 'workspace',
    share: 'not-shared',
    params: WorkerCodexProvidersParams,
    handler: async ({ on, selector }, { runtime }) => {
      if (on !== undefined) {
        const server = await runtime.resolveOrchestrationWorkerServer(on)
        return remoteWorkerCodexProviders(runtime, server, selector)
      }
      runtime.validateOrchestrationAgentLauncher(THIRD_PARTY_CODEX)
      return localWorkerCodexProviders(runtime.requireStore().getSettings(), selector)
    }
  })
]
