import { THIRD_PARTY_CODEX } from '../../../../../src/shared/agent-launch/catalog/agent-destination'
import { validSessionDestination } from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { supportsCodexProviders } from '../../../agents/mobile-codex-providers'
import type { MobileSessionGroups } from '../../mobile-session-groups'
import { SquareTerminal } from 'lucide-react-native'
import type { ActionSheetAction } from '../../../components/sheets/ActionSheetModal'
import type { Translate } from '../../../i18n/mobile-i18n'
import { agentForksConversations } from '../../../../../src/shared/agent-launch/startup/agent-resume-argv'
import { hostSupportsMobileChatFork } from '../../../terminal/session/creation/mobile-chat-fork-create-feedback'

export function canOfferMobileNativeChatCliFork(args: {
  agent: string
  hostCapabilities: readonly string[] | undefined
  workspaceOnPairedHost: boolean
}): boolean {
  return (
    args.workspaceOnPairedHost &&
    (args.agent !== THIRD_PARTY_CODEX || supportsCodexProviders(args.hostCapabilities)) &&
    agentForksConversations(args.agent) &&
    hostSupportsMobileChatFork(args.hostCapabilities, args.agent)
  )
}

export function getMobileNativeChatCliForkActions(args: {
  controller: Pick<MobileSessionGroups, 'connection' | 'terminalCreate'>
  tab: { sessionId: string; agent: string; codexProviderId?: string } | null
  workspaceOnPairedHost: boolean
  t: Translate
}): ActionSheetAction[] {
  const { client, hostCapabilities } = args.controller.connection
  const { handleCreateTerminal } = args.controller.terminalCreate
  const { tab } = args
  if (
    !client ||
    !tab ||
    !validSessionDestination(tab.agent, tab.codexProviderId) ||
    !canOfferMobileNativeChatCliFork({
      agent: tab.agent,
      hostCapabilities,
      workspaceOnPairedHost: args.workspaceOnPairedHost
    })
  ) {
    return []
  }
  return [
    {
      id: 'continueInTerminal',
      // The desktop's label for the same copy: the chat keeps its own session.
      label: args.t('session.nativeChatCliFork.continueInTerminal', 'Open a copy in terminal'),
      icon: SquareTerminal,
      onPress: () => {
        void handleCreateTerminal(
          undefined,
          {
            sourceChatFork: { sessionId: tab.sessionId, agent: tab.agent }
          },
          undefined,
          tab.codexProviderId
        )
      }
    }
  ]
}
