import {
  buildAgentSessionContinuationPrompt,
  type AgentSessionContinuationRequest
} from '../../../../../../shared/agent-session/conversation-context/agent-session-continuation'
import { AI_VAULT_SESSION_HANDOFF_TIMEOUT_MS } from '../../../../../../shared/ai-vault/contracts/ai-vault-session-handoff'
import {
  prepareAiVaultSessionContinuation,
  type AiVaultSessionContinuationTarget
} from '../../../../../../shared/ai-vault/resume/ai-vault-session-continuation'
import type { AiVaultSession } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import { withTimeout } from '../../../../../../shared/concurrency/promise-timeout-fallback'

/** Let the owning host validate a provider transcript or save a single database row. */
export async function loadHostAiVaultSessionContinuation(
  target: AiVaultSessionContinuationTarget & { session: AiVaultSession }
): Promise<AgentSessionContinuationRequest | null> {
  const { session } = target
  const saved = await withTimeout(
    window.api.aiVault.prepareSessionHandoff({
      agent: session.agent,
      ...(session.codexProviderId ? { codexProviderId: session.codexProviderId } : {}),
      filePath: session.filePath,
      sessionId: session.sessionId,
      executionHostId: session.executionHostId
    }),
    AI_VAULT_SESSION_HANDOFF_TIMEOUT_MS,
    {}
  )
  const request = prepareAiVaultSessionContinuation({
    ...target,
    savedTranscriptPath: saved.transcriptPath
  })
  return buildAgentSessionContinuationPrompt(request.source, 'focused') ? request : null
}
