import { extname } from 'node:path'
import { validAiVaultProviderBinding } from '#shared/ai-vault/contracts/ai-vault-provider-binding'
import { resolveCodexProviderTranscript } from '../../native-chat/transcript-discovery/codex-provider-transcript'
import { mapWithConcurrency } from '#shared/concurrency/map-with-concurrency'
import { hasUnsafeProviderSessionIdChars } from '#shared/agent-session/lifecycle/agent-session-resume'
import {
  AI_VAULT_SESSION_TITLE_REQUEST_MAX_COUNT,
  aiVaultSessionTitleKey,
  type AiVaultSessionTitleRequest,
  type AiVaultSessionTitlesResult
} from '#shared/ai-vault/contracts/ai-vault-session-title'
import { isCodexSessionRolloutFileName } from '../../codex/history/rollouts/codex-session-file-listing'
import { resolveAiVaultSessionTitlesInBackground } from '../scan-service/session-scanner-background'

const TRANSCRIPT_PATH_MAX_LENGTH = 32_768

function normalizeRequest(request: AiVaultSessionTitleRequest): AiVaultSessionTitleRequest | null {
  if (!validAiVaultProviderBinding(request.agent, request.codexProviderId)) {
    return null
  }
  const sessionId = request.sessionId.trim()
  if (!sessionId || sessionId.length > 512 || hasUnsafeProviderSessionIdChars(sessionId)) {
    return null
  }
  const destination = {
    agent: request.agent,
    sessionId,
    ...(request.codexProviderId ? { codexProviderId: request.codexProviderId } : {})
  }
  const transcriptPath = request.transcriptPath?.trim()
  if (
    !transcriptPath ||
    transcriptPath.length > TRANSCRIPT_PATH_MAX_LENGTH ||
    hasUnsafeProviderSessionIdChars(transcriptPath) ||
    (extname(transcriptPath).toLowerCase() !== '.jsonl' &&
      !(request.agent === 'codex' && isCodexSessionRolloutFileName(transcriptPath.toLowerCase())))
  ) {
    return destination
  }
  return { ...destination, transcriptPath }
}

export async function resolveLocalAiVaultSessionTitles(
  requests: AiVaultSessionTitleRequest[],
  signal?: AbortSignal
): Promise<AiVaultSessionTitlesResult> {
  const deduped = new Map<string, AiVaultSessionTitleRequest>()
  for (const request of requests.slice(0, AI_VAULT_SESSION_TITLE_REQUEST_MAX_COUNT)) {
    const normalized = normalizeRequest(request)
    if (!normalized) {
      continue
    }
    const key = aiVaultSessionTitleKey(normalized)
    const previous = deduped.get(key)
    if (!previous?.transcriptPath || normalized.transcriptPath) {
      deduped.set(key, normalized)
    }
  }
  const bounded = await mapWithConcurrency([...deduped.values()], 4, async (request) => {
    if (request.agent !== 'codex-third-party' || !request.transcriptPath) {
      return request
    }
    const transcriptPath = await resolveCodexProviderTranscript(
      request.sessionId,
      {
        codexProviderId: request.codexProviderId,
        filePath: request.transcriptPath,
        includeCompressedCodex: true
      },
      signal
    ).catch(() => null)
    return transcriptPath ? { ...request, transcriptPath } : null
  })
  return resolveAiVaultSessionTitlesInBackground(
    bounded.filter((request): request is AiVaultSessionTitleRequest => request !== null),
    signal
  )
}
