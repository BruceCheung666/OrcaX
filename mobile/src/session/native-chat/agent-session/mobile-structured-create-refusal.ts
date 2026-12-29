import type { TuiAgent } from '../../../../../src/shared/agent-launch/catalog/tui-agent'
import { failedMessage, unconfirmedMessage } from './mobile-structured-launch-messages'
import { isDefinitiveAgentSessionCreateRefusal } from '../../../../../src/shared/agent-session/failures/agent-session-definitive-refusal'
import type { AgentSessionRefusalReference } from '../../../../../src/shared/agent-session/failures/agent-session-wire-refusals'
import type { MobileStructuredAgentCreateResult } from './mobile-structured-agent-session-launch'

export function unknownCreateResult(
  agent: TuiAgent,
  error: unknown
): MobileStructuredAgentCreateResult {
  const message = error instanceof Error ? error.message.trim() : ''
  return { kind: 'unknown', message: message || unconfirmedMessage(agent) }
}

// Only definitive refusal permits failure/fallback; uncertain creates may already own a session and must not create a sibling.
export function classifyCreateRefusal(
  agent: TuiAgent,
  code: string,
  message: string,
  refusal?: AgentSessionRefusalReference,
  definitive = false
): MobileStructuredAgentCreateResult {
  if (!definitive && !isDefinitiveAgentSessionCreateRefusal(code)) {
    return unknownCreateResult(agent, new Error(message))
  }
  return {
    kind: 'failed',
    message: message || failedMessage(agent),
    ...(refusal ? { refusal } : {})
  }
}
