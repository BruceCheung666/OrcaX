import type { ConnectorCloudStatus } from '../../shared/bots/connector-cloud-status'
import type { ConnectorConversation } from '../../shared/connectors/connector-cloud-contract'
import type { ConnectorBotListFacts } from './connector-bot-list-facts'
import type { ConnectorTransport } from './connector-machine'
import type { ConnectorRefResolver } from './connector-ref-resolution'
import type {
  ConnectorBotPostBody,
  ConnectorReplyBody,
  postConnectorBotMessage,
  postConnectorReply
} from './connector-replies'

// Compatibility for readers of existing conversation records. No hosted transport is installed.
export type ConnectorCloud = ConnectorTransport & {
  signedInAccount(): string | null
  knownAccount(): string | null
  status(): ConnectorCloudStatus
  botListFacts(): ConnectorBotListFacts
  cloudFeatures(): ReadonlySet<string> | null
  orcaAccountName(): string
  needsSignIn(): boolean
  takesThreadReplies(): boolean
  refResolver(): ConnectorRefResolver | null
  repliesFilled(): void
  turnEndPending(conversation: ConnectorConversation, turnId: number): boolean
  reply(
    body: ConnectorReplyBody,
    proceed?: () => boolean,
    observe?: (transport: ConnectorTransport) => ConnectorTransport
  ): ReturnType<typeof postConnectorReply> | null
  postAsBot(
    botId: string,
    body: ConnectorBotPostBody
  ): ReturnType<typeof postConnectorBotMessage> | null
  withConnection<T>(run: () => Promise<T>, options?: { temporary?: boolean }): Promise<T>
}
