import { agentDestinationKey } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import { getKnownExecutionHostIdForWorktree } from '@/lib/workspace/ownership/worktree-runtime-owner'
import { validAiVaultProviderBinding } from '../../../../../../shared/ai-vault/contracts/ai-vault-provider-binding'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import type { OriginalPaneState } from './ai-vault-original-pane'

export type PaneMatchState = OriginalPaneState | Pick<OriginalPaneState, 'agentStatusByPaneKey'>

export function paneDestinationKey(
  state: PaneMatchState,
  agent: string,
  row: { codexProviderId?: string; worktreeId?: string }
): string {
  if (agent !== 'codex-third-party') {
    return agent
  }
  const host =
    row.worktreeId && 'agentConversationsByPaneKey' in state
      ? getKnownExecutionHostIdForWorktree(state, row.worktreeId)
      : null
  return `${host ?? ''}\0${agentDestinationKey(agent, row.codexProviderId)}`
}

export function historyDestinationKey(session: AiVaultSession): string {
  if (!validAiVaultProviderBinding(session.agent, session.codexProviderId)) {
    return ''
  }
  return session.agent === 'codex-third-party'
    ? `${session.executionHostId}\0${agentDestinationKey(session.agent, session.codexProviderId)}`
    : session.agent
}

export function agentMatches(
  state: PaneMatchState,
  session: AiVaultSession,
  agent: string | undefined,
  row: { codexProviderId?: string; worktreeId?: string }
): boolean {
  return (
    agent === session.agent &&
    paneDestinationKey(state, agent, row) === historyDestinationKey(session)
  )
}
