// The replay-safe launches running on each runtime, so a retry with the same operation joins them.
import type { AgentLaunchResult } from '#shared/agent-launch/contracts/agent-launch-intent'
import type { OrcaRuntimeService } from '../../../orca-runtime'

import { agentSessionOperationKey } from '#shared/agent-session/lifecycle/operations/agent-session-operation-ledger'
import type { RpcContext } from '../../core'
import { agentLaunchOperationCallerKey } from './agent-launch-replay'

type ActiveAgentLaunch = {
  fingerprint: string
  promise: Promise<AgentLaunchResult>
}

const activeAgentLaunchesByRuntime = new WeakMap<
  OrcaRuntimeService,
  Map<string, ActiveAgentLaunch>
>()

export function activeAgentLaunchesFor(
  runtime: OrcaRuntimeService
): Map<string, ActiveAgentLaunch> {
  let active = activeAgentLaunchesByRuntime.get(runtime)
  if (!active) {
    active = new Map()
    activeAgentLaunchesByRuntime.set(runtime, active)
  }
  return active
}

export function joinAgentLaunch(
  context: RpcContext,
  operationId: string,
  fingerprint: string,
  run: () => Promise<AgentLaunchResult>
): Promise<AgentLaunchResult> {
  const callerKey = agentLaunchOperationCallerKey(context)
  const key = agentSessionOperationKey(callerKey, operationId)
  const activeAgentLaunches = activeAgentLaunchesFor(context.runtime)
  const active = activeAgentLaunches.get(key)
  if (active) {
    if (active.fingerprint !== fingerprint) {
      return Promise.reject(new Error('agent_session_operation_conflict'))
    }
    return active.promise
  }

  let promise: Promise<AgentLaunchResult>
  promise = run().finally(() => {
    if (activeAgentLaunches.get(key)?.promise === promise) {
      activeAgentLaunches.delete(key)
    }
  })
  activeAgentLaunches.set(key, { fingerprint, promise })
  return promise
}
