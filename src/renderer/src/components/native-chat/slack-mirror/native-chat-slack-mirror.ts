// A bot chat's Slack thread, read once per chat from the bot home's links, for its composer item and
// its message rows; rows read their own post from it, so no row subscribes to anything.
import { createContext, useCallback, useContext } from 'react'
import {
  useConfirmationDialog,
  type ConfirmationDialogContextValue
} from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { translate } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import type { ExternalConversationLink } from '../../../../../shared/connectors/external-conversation-link'
import type { SlackMirrorStatus } from '../../../../../shared/connectors/connector-slack-mirror-contract'

export type NativeChatSlackMirror = {
  /** The bot as the catalog has it now; null once it is gone. */
  bot: () => Bot | null
  botName: string
  sessionId: string
  link: ExternalConversationLink
  /** Some message of this chat is in the thread. */
  anyPosted: boolean
  setOn: (on: boolean) => Promise<boolean>
  post: (itemId: string, action: 'retry' | 'dismiss' | 'delete') => Promise<boolean>
  status: () => Promise<SlackMirrorStatus | null>
}

export const NativeChatSlackMirrorContext = createContext<NativeChatSlackMirror | null>(null)

export function useNativeChatSlackMirrorContext(): NativeChatSlackMirror | null {
  return useContext(NativeChatSlackMirrorContext)
}

/** The confirm a rewind asks with: in a chat that posted to Slack it says those posts stay. */
export function useNativeChatRewindConfirm(): ConfirmationDialogContextValue {
  const confirm = useConfirmationDialog()
  const anyPosted = useNativeChatSlackMirrorContext()?.anyPosted === true
  return useCallback(
    (options) =>
      confirm(
        anyPosted
          ? {
              ...options,
              details: translate(
                'components.native-chat.slackMirror.rewindStays',
                'Messages already in Slack stay there.'
              )
            }
          : options
      ),
    [confirm, anyPosted]
  )
}
