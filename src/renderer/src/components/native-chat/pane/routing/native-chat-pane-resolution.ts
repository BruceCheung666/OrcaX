import type { AgentType } from '#shared/agent-status/contracts/agent-status-types'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { isCodexAgent, THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { isNativeChatSupportedAgent } from '../../../../../../shared/native-chat/native-chat-agent-support'
import { nativeChatAvailabilityAgent } from '../../../../../../shared/native-chat/native-chat-availability'

export type NativeChatPaneResolutionInput = {
  /** Composite `${tabId}:${leafId}` key of the active leaf. */
  paneKey: string
  /** Launch metadata supplies the label until live status reports an agent. */
  launchAgent?: TuiAgent | null
  agentStatusEntry?: {
    agentType: AgentType | undefined
    codexProviderId?: string
    sessionId: string | null
    transcriptPath: string | null
  }
  ptyId: string | null
  /** Title/foreground fallback; launch metadata and hook status take precedence. */
  resolvedAgent?: TuiAgent | null
}

export type NativeChatPaneResolution = {
  agent: AgentType
  codexProviderId?: string
  sessionId: string | null
  /** Prefer hook paths; recent Claude Code paths can diverge from session ids. */
  transcriptPath: string | null
  ptyId: string | null
  paneKey: string
}

/** Resolve agent evidence even before its provider session arrives; return null without an agent. */
export function resolveNativeChatSession(
  input: NativeChatPaneResolutionInput
): NativeChatPaneResolution | null {
  const detected = nativeChatAvailabilityAgent({
    detectedAgent: input.agentStatusEntry?.agentType,
    launchAgent: input.launchAgent,
    resolvedAgent: input.resolvedAgent
  })
  const agent =
    isCodexAgent(detected) &&
    (input.launchAgent === THIRD_PARTY_CODEX || input.agentStatusEntry?.codexProviderId)
      ? THIRD_PARTY_CODEX
      : detected
  if (!agent || !isNativeChatSupportedAgent(agent)) {
    return null
  }
  return {
    agent,
    ...(agent === THIRD_PARTY_CODEX && input.agentStatusEntry?.codexProviderId
      ? { codexProviderId: input.agentStatusEntry.codexProviderId }
      : {}),
    sessionId: input.agentStatusEntry?.sessionId ?? null,
    transcriptPath: input.agentStatusEntry?.transcriptPath ?? null,
    ptyId: input.ptyId,
    paneKey: input.paneKey
  }
}
