import { THIRD_PARTY_CODEX } from '../../../../src/shared/agent-launch/catalog/agent-destination'
import type { TuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent'
import type { AgentLaunchPrompt } from '../../../../src/shared/agent-launch/contracts/agent-launch-intent'
import type { WorktreeCreateAgentLaunch } from '../../session/agent-launch/agent-launch-request'

import { EMPTY_ORCA_HOOK_CONTENT_HASH } from '../../../../src/shared/hashing/orca-hook-content-hash'
export async function resolveAgentLaunchRoute(
  launch: WorktreeCreateAgentLaunch | undefined,
  approvedSetupHash: string | undefined
): Promise<{
  agent: TuiAgent
  codexProviderId?: string
  replay: boolean
  prompt?: AgentLaunchPrompt
} | null> {
  if (!launch) {
    return null
  }
  const support = await launch.supported
  // A host whose launch receipt can't report skipped setup would drop approved setup silently; worktree.create reports it.
  // An empty pin can only skip setup nobody saw, so it keeps agent.launch.
  // Older hosts without draft-prompt support drop unsent drafts on terminal outcomes, so retain worktree.create there.
  if (
    !support ||
    (launch.agent === THIRD_PARTY_CODEX && !support.supportsCodexProviders) ||
    (launch.prompt?.delivery === 'draft' && !support.supportsDraftPrompt) ||
    (approvedSetupHash &&
      approvedSetupHash !== EMPTY_ORCA_HOOK_CONTENT_HASH &&
      !support.reportsSetupTrustMismatch)
  ) {
    return null
  }
  return {
    agent: launch.agent,
    codexProviderId: launch.codexProviderId,
    replay: support.replay,
    ...(launch.prompt ? { prompt: launch.prompt } : {})
  }
}
