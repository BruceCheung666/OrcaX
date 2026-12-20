import { join } from 'node:path'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import { accountCodexProviderId } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import {
  admitCodexProviderTranscript,
  findCodexProviderTranscript
} from '../../../native-chat/transcript-discovery/codex-provider-transcript'
import {
  resumeInvocationAfterMarker,
  type StructuredAgentCliConversations
} from '../../../native-chat/conversation-adoption/structured-agent-cli-conversations'
import { codexProviderHome } from '../../providers/codex-provider-paths'

export const THIRD_PARTY_CODEX_CLI_CONVERSATIONS: StructuredAgentCliConversations = {
  transcriptImport: {
    readableContext: { kind: 'file' },
    conversationStore: ({ accountHome }) => {
      const id = accountCodexProviderId(accountHome)
      return id ? join(codexProviderHome(id), 'sessions') : null
    },
    accountHomeCandidates: ({ selectedAccountHome }) =>
      accountCodexProviderId(selectedAccountHome) ? [selectedAccountHome] : [],
    admitTranscriptPath: ({ store, transcriptPath }) =>
      admitCodexProviderTranscript(store, transcriptPath),
    findTranscript: ({ providerSessionId, store, strictErrors }) =>
      findCodexProviderTranscript(store, providerSessionId, {
        strictErrors,
        includeCompressedCodex: true
      })
  },
  sessionHistory: {
    rowAgents: [THIRD_PARTY_CODEX],
    rowSessionId: (link) => link.handle.nativeId,
    parseResumeArgs: (args) => resumeInvocationAfterMarker(args, ['resume'])
  }
}
