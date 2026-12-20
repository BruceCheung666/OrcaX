import { translate } from '../../../i18n/mobile-i18n'
import type { TuiAgent } from '../../../../../src/shared/agent-launch/catalog/tui-agent'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../../../src/shared/agent-launch/catalog/tui-agent-display-names'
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

export const unconfirmedMessage = (agent: TuiAgent): string =>
  translate(
    'chat.agentSession.launchUnconfirmed',
    'The {{agent}} chat result could not be confirmed.',
    { agent: TUI_AGENT_DISPLAY_NAMES[agent] }
  )

const failedMessage = (agent: TuiAgent): string =>
  translate('chat.agentSession.launchFailed', 'Could not open {{agent}} chat.', {
    agent: TUI_AGENT_DISPLAY_NAMES[agent]
  })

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
