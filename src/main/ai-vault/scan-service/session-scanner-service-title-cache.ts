import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import {
  aiVaultSessionTitleKey,
  isAiVaultTitleAgent
} from '../../../shared/ai-vault/contracts/ai-vault-session-title'
import type { CachedAiVaultSessionTitle } from '../session-titles/session-title-file-reader'

export function cacheServiceTitle(
  titleIndex: Map<string, CachedAiVaultSessionTitle>,
  title: CachedAiVaultSessionTitle,
  maxEntries = 1_024
): void {
  const key = aiVaultSessionTitleKey(title)
  titleIndex.delete(key)
  titleIndex.set(key, title)
  while (titleIndex.size > maxEntries) {
    const oldest = titleIndex.keys().next().value
    if (oldest === undefined) {
      break
    }
    titleIndex.delete(oldest)
  }
}

export function cacheListedSessionTitles(
  titleIndex: Map<string, CachedAiVaultSessionTitle>,
  sessions: readonly AiVaultSession[]
): void {
  for (const session of sessions) {
    if (isAiVaultTitleAgent(session.agent) && session.title.trim()) {
      cacheServiceTitle(titleIndex, {
        agent: session.agent,
        ...(session.codexProviderId ? { codexProviderId: session.codexProviderId } : {}),
        sessionId: session.sessionId,
        title: session.title.trim(),
        ...(session.titleKind ? { kind: session.titleKind } : { transcriptPath: session.filePath })
      })
    }
  }
}
