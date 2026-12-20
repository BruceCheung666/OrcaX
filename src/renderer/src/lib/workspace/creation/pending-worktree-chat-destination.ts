import { validSessionDestination } from '../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection } from '../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { PendingWorktreeCreation } from './pending-worktree-creation'

/** Effective agent for a pending native chat creation, following any pre-launch harness pick. */
export function pendingCreationChatAgent(
  entry: Pick<PendingWorktreeCreation, 'chatLaunchPick' | 'request'> | undefined
): TuiAgent | null {
  return entry?.chatLaunchPick?.agent ?? entry?.request.agent ?? null
}

export function pendingCreationCodexProviderId(
  entry: Pick<PendingWorktreeCreation, 'chatLaunchPick' | 'request'> | undefined
): string | undefined {
  return entry?.chatLaunchPick
    ? entry.chatLaunchPick.codexProviderId
    : entry?.request.codexProviderId
}

/** Freeze the destination when a message is queued. A later pre-launch pick can change it. */
export function pendingCreationChatTarget(
  entry: Pick<PendingWorktreeCreation, 'chatLaunchPick' | 'request'>
): StructuredAgentSessionTargetSelection | null {
  const agent = pendingCreationChatAgent(entry)
  const codexProviderId = pendingCreationCodexProviderId(entry)
  if (!agent || !validSessionDestination(agent, codexProviderId)) {
    return null
  }
  const { permissionMode, ...options } = pendingCreationChatOptions(entry) ?? {}
  return {
    agent,
    ...(codexProviderId ? { codexProviderId } : {}),
    ...(permissionMode ? { permissionMode } : {}),
    ...(Object.keys(options).length ? { options } : {})
  }
}

/** Effective chat session options for a pending native chat creation. */
export function pendingCreationChatOptions(
  entry: Pick<PendingWorktreeCreation, 'chatLaunchPick' | 'request'> | undefined
): Readonly<Record<string, string>> | undefined {
  return entry?.chatLaunchPick
    ? entry.chatLaunchPick.options
    : (entry?.request.launchInputs?.chatSessionOptions ??
        entry?.request.launchInputs?.sessionOptions)
}
