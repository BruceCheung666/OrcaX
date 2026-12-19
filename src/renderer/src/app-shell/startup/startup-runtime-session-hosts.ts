import {
  toRuntimeExecutionHostId,
  toSshExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import { getRuntimeSshAccess } from '../../../../shared/remote-runtime/host-catalog/runtime-environments'

async function listPairedRuntimeEnvironmentsForStartup() {
  try {
    return await window.api.runtimeEnvironments.list()
  } catch (err) {
    console.warn('Failed to list runtime session hosts for startup:', err)
    return []
  }
}

export async function listRuntimeSessionHostsForStartup(): Promise<{
  hostIds: ExecutionHostId[]
  sshHostIdByRuntimeHostId: Map<ExecutionHostId, ExecutionHostId>
}> {
  const sshHostIdByRuntimeHostId = new Map<ExecutionHostId, ExecutionHostId>()
  const hostIds = new Set<ExecutionHostId>()
  const environments = await listPairedRuntimeEnvironmentsForStartup()
  for (const environment of environments) {
    const hostId = toRuntimeExecutionHostId(environment.id)
    const sshTargetId = getRuntimeSshAccess(environment)?.sshTargetId
    if (sshTargetId) {
      sshHostIdByRuntimeHostId.set(hostId, toSshExecutionHostId(sshTargetId))
    }
    hostIds.add(hostId)
  }
  return { hostIds: [...hostIds], sshHostIdByRuntimeHostId }
}
