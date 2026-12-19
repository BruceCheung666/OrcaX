import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { nativeChatLaunchPromptDraftScopeKey } from '../native-chat/drafts/native-chat-launch-draft-source'

export function agentLaunchPromptScopeKey(entry: AgentPickerEntry): string {
  return nativeChatLaunchPromptDraftScopeKey(
    entry.worktreeId ?? '',
    entry.rows[0]?.codexProfile ? `codex:${entry.rows[0].codexProfile.id}` : entry.agent,
    entry.rows[0]?.executionHostId ?? 'local'
  )
}
