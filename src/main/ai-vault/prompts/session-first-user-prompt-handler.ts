import { validAiVaultProviderBinding } from '../../../shared/ai-vault/contracts/ai-vault-provider-binding'
import { splitOrcaJournalSessionPath } from '../../../shared/ai-vault/session-display/orca-journal-session-path'
import { journalDomainDatabasePath } from '../../native-chat/agent-session-journal/database/journal-host-database'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import { resolveCodexProviderTranscript } from '../../native-chat/transcript-discovery/codex-provider-transcript'
import type {
  AiVaultFirstUserPromptArgs,
  AiVaultFirstUserPromptResult
} from '../../../shared/ai-vault/contracts/ai-vault-types'
import { readAiVaultFirstUserPromptInBackground } from '../scan-service/session-scanner-background'

export async function handleAiVaultGetFirstUserPrompt(
  args?: AiVaultFirstUserPromptArgs
): Promise<AiVaultFirstUserPromptResult> {
  if (!args || typeof args.filePath !== 'string' || typeof args.agent !== 'string') {
    return { prompt: null }
  }
  if (!validAiVaultProviderBinding(args.agent, args.codexProviderId)) {
    return { prompt: null }
  }
  let filePath = args.filePath
  if (args.agent === 'codex-third-party') {
    if (args.codexHome != null || typeof args.sessionId !== 'string' || !args.sessionId.trim()) {
      return { prompt: null }
    }
    const journal = splitOrcaJournalSessionPath(filePath)
    if (journal) {
      if (journal.dbPath !== journalDomainDatabasePath(getProfileUserDataPath())) {
        return { prompt: null }
      }
    } else {
      const path = await resolveCodexProviderTranscript(args.sessionId, {
        codexProviderId: args.codexProviderId,
        filePath,
        includeCompressedCodex: true
      }).catch(() => null)
      if (!path) {
        return { prompt: null }
      }
      filePath = path
    }
  }
  return readAiVaultFirstUserPromptInBackground({
    agent: args.agent,
    filePath,
    codexProviderId: args.codexProviderId,
    sessionId: typeof args.sessionId === 'string' ? args.sessionId : undefined,
    executionHostId: args.executionHostId,
    codexHome: args.codexHome
  })
}
