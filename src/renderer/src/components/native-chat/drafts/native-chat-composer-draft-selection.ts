import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { sessionMatchesTarget } from '../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { NativeChatComposerTargetSelection } from './native-chat-composer-draft-storage'

export function composerPickIsCurrent(
  picked: NativeChatComposerTargetSelection,
  activeAgent: string,
  activeCodexProviderId: string | undefined,
  hostId: ExecutionHostId
): boolean {
  return (
    picked.pickedFromAgent === activeAgent &&
    picked.pickedFromCodexProviderId === activeCodexProviderId &&
    (picked.pickedOnHost
      ? picked.pickedOnHost === hostId
      : !picked.codexProviderId && !picked.pickedFromCodexProviderId) &&
    !sessionMatchesTarget({ provider: activeAgent, codexProviderId: activeCodexProviderId }, picked)
  )
}
