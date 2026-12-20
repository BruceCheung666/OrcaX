import type { StructuredAgentSessionTargetSelection } from './structured-agent-session-send-mutation'

/** A message picked for another agent than the chat runs. */
export function structuredAgentSessionSendSwitchesAgent(
  targetAgent: string | undefined,
  currentAgent: string | undefined,
  targetCodexProviderId?: string,
  currentCodexProviderId?: string
): boolean {
  return (
    targetAgent !== undefined &&
    currentAgent !== undefined &&
    (targetAgent !== currentAgent || targetCodexProviderId !== currentCodexProviderId)
  )
}

/** The one rule: a message for another agent never joins the running agent's turn. */
export function structuredAgentSessionSendDelivery(input: {
  requested: 'queue-if-active' | undefined
  targetAgent: string | undefined
  currentAgent: string | undefined
  targetCodexProviderId?: string
  currentCodexProviderId?: string
}): 'queue' | 'steer' {
  return input.requested === 'queue-if-active' ||
    structuredAgentSessionSendSwitchesAgent(
      input.targetAgent,
      input.currentAgent,
      input.targetCodexProviderId,
      input.currentCodexProviderId
    )
    ? 'queue'
    : 'steer'
}

/** What a client puts on the wire: its intent and the pick, never a decision about the pick. */
export function structuredAgentSessionSendWire(input: {
  requested: 'queue-if-active' | undefined
  queueSupported: boolean
  targetSelection: StructuredAgentSessionTargetSelection | undefined
  currentAgent: string
  currentCodexProviderId?: string
}): { delivery?: 'queue-if-active'; targetSelection?: StructuredAgentSessionTargetSelection } {
  const queues =
    structuredAgentSessionSendDelivery({
      requested: input.requested,
      targetAgent: input.targetSelection?.agent,
      currentAgent: input.currentAgent,
      targetCodexProviderId: input.targetSelection?.codexProviderId,
      currentCodexProviderId: input.currentCodexProviderId
    }) === 'queue'
  return {
    ...(queues && input.queueSupported ? { delivery: 'queue-if-active' as const } : {}),
    ...(input.targetSelection ? { targetSelection: input.targetSelection } : {})
  }
}
