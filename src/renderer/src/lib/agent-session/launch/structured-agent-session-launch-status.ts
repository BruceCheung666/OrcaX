import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { structuredLaunchesHoldingIdentity } from './structured-agent-session-launch-holders'
import type { StructuredAgentLaunchStatus } from './structured-agent-session-launch-registry'
import { structuredLaunchStates } from './structured-agent-session-launch-state-store'
import { structuredAgentSessionLaunchHasRetainedInput } from './structured-agent-session-launch-input'

/** Whether a chat for this pair is being created here: its own first create, or an adoption. */
export function getStructuredAgentLaunchStatus(
  worktreeId: string,
  agent: TuiAgent,
  codexProviderId?: string
): StructuredAgentLaunchStatus {
  // Any launch holding an identity for this pair, adopted conversations included, is starting here.
  // A failed chat is not, nor an unconfirmed or retried blank one: a new launch opens its own chat.
  const states = structuredLaunchesHoldingIdentity(() => true).filter(
    (state) =>
      state.intent.worktreeId === worktreeId &&
      state.intent.agent === agent &&
      (codexProviderId === undefined || state.intent.codexProviderId === codexProviderId) &&
      !state.operationEnded &&
      !structuredAgentSessionLaunchHasRetainedInput(worktreeId, state.intent.sessionId)
  )
  if (states.length === 0) {
    return 'idle'
  }
  return states.some((state) => state.visibilityUnknown) ? 'unknown' : 'pending'
}

/** Whether any agent's chat create in this worktree is still unsettled: pending or unanswered. */
export function hasStructuredAgentLaunchInWorktree(worktreeId: string): boolean {
  const checkedAgents = new Set<TuiAgent>()
  for (const state of structuredLaunchStates()) {
    if (state.intent.worktreeId === worktreeId && !checkedAgents.has(state.intent.agent)) {
      checkedAgents.add(state.intent.agent)
      if (getStructuredAgentLaunchStatus(worktreeId, state.intent.agent) !== 'idle') {
        return true
      }
    }
  }
  return false
}
