import type { AgentStatusEntry } from '../../../../shared/agent-status/contracts/agent-status-types'
import {
  CODEX_PROFILE_ENV,
  isCodexProfileId
} from '../../../../shared/agent-accounts/codex/codex-profiles'
import {
  heldLaunchConfig,
  launchStatement,
  type PtyLaunchFacts
} from '../../terminal/launch/launch-evidence'

/** A pane's projected agent status as a session-tabs frame publishes it. The frame names its
 *  worktree on every agent: a restored row without a live PTY names none, and clients decide row
 *  ownership (and retraction) by worktree. A session its user ended is marked so clients forget it. The turn stamp and owner's launch fact travel on the tab. */
export function frameAgentStatus(
  projected: (AgentStatusEntry & { turnCompletedAt?: number }) | undefined,
  worktreeId: string,
  pty?: PtyLaunchFacts | null,
  /** Read only for a status that names a session. */
  resumeRetired: () => boolean = () => false
): {
  agentStatus?: AgentStatusEntry
  projectedTurnCompletedAt?: number
  launchAttested?: boolean
  codexProfileId?: string
} {
  const profileId = heldLaunchConfig(pty, 'codex')?.agentEnv[CODEX_PROFILE_ENV]
  const profile = isCodexProfileId(profileId) ? { codexProfileId: profileId } : {}
  if (!projected) {
    return profile
  }
  const { turnCompletedAt, ...fields } = projected
  const statement = pty ? launchStatement(pty, fields.agentType) : undefined
  return {
    ...profile,
    agentStatus: {
      ...fields,
      worktreeId,
      ...(fields.providerSession && resumeRetired() ? { resumeRetired: true as const } : {})
    },
    ...(statement !== undefined ? { launchAttested: statement !== null } : {}),
    ...(turnCompletedAt !== undefined ? { projectedTurnCompletedAt: turnCompletedAt } : {})
  }
}
