import { useTranslate } from '@/i18n/use-translate'
import { botHostHas, useBotHostHas } from '@/lib/bot-host-status'
import { BOTS_CONNECTORS_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { ComponentType } from 'react'
import { useSyncExternalStore } from 'react'
import {
  readLocalRuntimeCapabilitiesOrUnknown,
  subscribeLocalRuntimeCapabilityObservation
} from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import { IMESSAGE_HOST_CAPABILITY } from '../../../../shared/connector-imessage-contract'
import { MessageCircle } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useBotLark } from '@/lib/bot-lark-state'
import { imessageState } from '@/lib/bot-imessage-state'
import { useBotTelegram } from '@/lib/bot-telegram-state'
import { botLarkApps, botTelegramBots, type Bot } from '../../../../shared/bot-types'
import { localConnectorStartupError } from './bot-connector-status'
import { GoogleIcon } from '../icons/GoogleIcon'
import { LarkIcon } from '../icons/LarkIcon'
import { TelegramIcon } from '../icons/TelegramIcon'

export type BotConnector = {
  id: 'imessage' | 'telegram' | 'lark' | 'google'
  label: string
  Icon: ComponentType<{ className?: string }>
  available: boolean
  /** link: an account the connector list links. chat: set up by asking the bot in its Chat. */
  add: 'link' | 'chat'
}

/** Where people can reach a bot, in the order every connector list shows them. */
export const BOT_CONNECTORS: readonly BotConnector[] = [
  {
    id: 'telegram',
    get label() {
      return translate('bots.telegram.serviceName', 'Telegram')
    },
    Icon: TelegramIcon,
    available: true,
    add: 'link'
  },
  {
    id: 'lark',
    get label() {
      return translate('bots.lark.service.combined', 'Feishu / Lark')
    },
    Icon: LarkIcon,
    available: true,
    add: 'link'
  },
  { id: 'google', label: 'Google', Icon: GoogleIcon, available: true, add: 'link' }
]

/** The connectors that link an account, for lists of linked accounts across bots. */
export const ACCOUNT_CONNECTORS = BOT_CONNECTORS.filter((connector) => connector.add === 'link')

export function useBotConnectorAvailable(
  hostId: ExecutionHostId = LOCAL_EXECUTION_HOST_ID
): (connector: BotConnector) => boolean {
  const telegram = useBotTelegram(hostId)
  const lark = useBotLark(hostId)
  const localOn = {
    telegram: localConnectorAvailable(telegram),
    lark: localConnectorAvailable(lark)
  }
  return (connector) =>
    connector.available &&
    connector.add === 'link' &&
    (connector.id === 'telegram' || connector.id === 'lark'
      ? localOn[connector.id]
      : connector.id === 'imessage' || connector.id === 'google')
}

/** The same test the bot's Connectors settings use, for connectors a bot's own record shows. */
export function connectorAdded(
  bot: Bot,
  id: BotConnector['id'],
  linkedId = imessageState.read(bot.hostId)?.botId ?? null
): boolean {
  return (
    (id === 'imessage' && linkedId === bot.id) ||
    (id === 'telegram' && botTelegramBots(bot).length > 0) ||
    (id === 'lark' && botLarkApps(bot).length > 0) ||
    (id === 'google' && bot.google === true)
  )
}

/** A computer's line for a connector whose links live on its bots. */
export function botsLinkSummary(bots: readonly Bot[], id: 'telegram' | 'lark'): string {
  return bots.some((bot) => connectorAdded(bot, id))
    ? translate('settings.bots.slackConnected', 'Connected')
    : id === 'telegram'
      ? translate('settings.bots.noTelegramBots', 'No bots on Telegram yet')
      : translate('settings.bots.noLarkBots', 'No bots on Feishu / Lark yet')
}

export function useBotConnectorState(bot: Bot): {
  catalog: readonly BotConnector[]
  available: (connector: BotConnector) => boolean
  added: (connector: BotConnector) => boolean
} {
  const t = useTranslate()
  const supported = useIMessageSupported(bot.hostId)
  const linkedId = imessageState.useView(bot.hostId, supported)?.botId ?? null
  const catalog: readonly BotConnector[] = supported
    ? [
        ...BOT_CONNECTORS,
        {
          id: 'imessage',
          label: t('bots.imessage.name', 'iMessage'),
          Icon: MessageCircle,
          available: true,
          add: 'link'
        }
      ]
    : BOT_CONNECTORS
  const accountAvailable = useBotConnectorAvailable(bot.hostId)
  const setUpHere = useBotHostHas(bot.hostId, BOTS_CONNECTORS_RUNTIME_CAPABILITY)
  return {
    catalog: catalog.filter(
      (connector) =>
        (connector.id !== 'telegram' || accountAvailable(connector)) &&
        (connector.id !== 'lark' || accountAvailable(connector))
    ),
    available: (connector) =>
      accountAvailable(connector) && (setUpHere || connector.id === 'google'),
    added: (connector) => connectorAdded(bot, connector.id, supported ? linkedId : null)
  }
}

export function localConnectorAvailable(view: { status: string; error?: string }): boolean {
  return view.status === 'ready' || localConnectorStartupError(view) !== undefined
}

export function useIMessageSupported(hostId: ExecutionHostId) {
  const local = useSyncExternalStore(
    subscribeLocalRuntimeCapabilityObservation,
    readLocalRuntimeCapabilitiesOrUnknown
  )
  const server = useBotHostHas(hostId, IMESSAGE_HOST_CAPABILITY)
  const supported =
    hostId === LOCAL_EXECUTION_HOST_ID ? local?.includes(IMESSAGE_HOST_CAPABILITY) : server
  return Boolean(supported)
}

export const readIMessageSupported = (hostId: ExecutionHostId) =>
  hostId === LOCAL_EXECUTION_HOST_ID
    ? readLocalRuntimeCapabilitiesOrUnknown()?.includes(IMESSAGE_HOST_CAPABILITY)
    : botHostHas(hostId, IMESSAGE_HOST_CAPABILITY)
