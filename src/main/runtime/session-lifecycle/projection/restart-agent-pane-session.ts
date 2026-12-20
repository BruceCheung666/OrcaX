import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { ClaudeResumeFolder } from '../../../../shared/agent-launch/startup/claude-resume-folder'
import type { RuntimePtyWorktreeRecord } from '../../terminal/records/runtime-terminal-state-records'
import { codexProviderRecordingMatches } from '../../../../shared/agent-launch/startup/codex-provider-destination'

export type AgentPaneRestartSession = {
  agent: TuiAgent
  codexProviderId?: string
  providerSession: AgentProviderSessionMetadata | null
  followupPrompt?: string
  followupBeforePaste?: (ptyId: string) => Promise<string | undefined>
  assertBeforeCreate?: () => void
  assertBeforeFollowup?: () => void
  alreadyAtRest?: boolean
  useSelectedAccount?: true
  claudeResumeFolder?: ClaudeResumeFolder
}

export function resolvePaneRestartDestination(
  pty: Pick<RuntimePtyWorktreeRecord, 'codexProviderId' | 'launchConfig'>,
  session: Pick<AgentPaneRestartSession, 'agent' | 'codexProviderId'>
): Pick<AgentPaneRestartSession, 'agent' | 'codexProviderId'> | null {
  const recorded = pty.codexProviderId ?? pty.launchConfig?.codexProviderId
  const id = session.codexProviderId ?? recorded
  if (
    !codexProviderRecordingMatches(session.agent, id, recorded) ||
    (pty.launchConfig?.codexProviderId !== undefined &&
      pty.launchConfig.codexProviderId !== recorded)
  ) {
    return null
  }
  return { agent: session.agent, ...(id ? { codexProviderId: id } : {}) }
}
