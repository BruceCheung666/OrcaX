// Setup service for Telegram token setup, webhook guard, privacy check, candidate people & disconnect.
import type { Bot } from '../../shared/bot-types'
import {
  BOT_TELEGRAM_LINK_LIMIT,
  extractTelegramBotIdFromToken,
  isValidTelegramBotToken,
  normalizeTelegramUsername,
  type ConnectorTelegramCheckPrivacyResult,
  type ConnectorTelegramFinishConnectInput,
  type ConnectorTelegramFinishConnectResult
} from '../../shared/connector-bot-telegram-contract'
import type { LocalConnectorConnectHost } from '../connector-cloud/local-connector-host-rpc'
import { TelegramApiError } from './telegram-api-types'
import { TelegramBotApiClient } from './telegram-bot-api'
import type { TelegramBotCredential } from './telegram-credential-store'
import type { TelegramHostService } from './telegram-host-service'
import { commitTelegramLink, telegramUnlinkEdit } from './telegram-link-record'

export { listTelegramCandidatePeople } from './telegram-people-directory'

export type UpdateBotFn = (botId: string, updater: (saved: Bot) => Partial<Bot>) => Promise<unknown>
type TelegramConnectHost = LocalConnectorConnectHost<TelegramHostService, TelegramBotCredential>

export async function finishTelegramConnect(p: {
  host: TelegramConnectHost
  updateBot: UpdateBotFn
  input: ConnectorTelegramFinishConnectInput
  apiBaseUrl?: string
  fetchFn?: typeof fetch
}): Promise<ConnectorTelegramFinishConnectResult> {
  const token = p.input.token.trim()
  if (!isValidTelegramBotToken(token) || !extractTelegramBotIdFromToken(token)) {
    return { status: 'auth_error', error: 'invalid_token' }
  }
  const api = new TelegramBotApiClient({ token, apiBaseUrl: p.apiBaseUrl, fetchFn: p.fetchFn })
  let me
  try {
    me = await api.getMe()
    const webhook = await api.getWebhookInfo()
    if (webhook.url) {
      if (!p.input.clearExistingWebhook) {
        return { status: 'webhook_conflict', webhookUrl: webhook.url }
      }
      await api.deleteWebhook(false)
    }
  } catch (error) {
    return {
      status: 'auth_error',
      error:
        error instanceof TelegramApiError && error.kind === 'unauthorized'
          ? 'unauthorized'
          : error instanceof Error
            ? error.message
            : 'connect_failed'
    }
  }
  const telegramBotId = String(me.id)
  const botUsername = normalizeTelegramUsername(me.username ?? p.input.botUsername ?? '')
  const ownerUsername = p.input.ownerUsername
    ? normalizeTelegramUsername(p.input.ownerUsername)
    : undefined
  const cred = {
    telegramBotId,
    botToken: token,
    botUsername,
    botName: me.first_name || undefined,
    botId: p.input.botId,
    ownerUserId: p.input.ownerUserId,
    ownerName: p.input.ownerName,
    ownerUsername,
    canReadAllGroupMessages: me.can_read_all_group_messages,
    canJoinGroups: me.can_join_groups,
    hasTopicsEnabled: me.has_topics_enabled,
    updatedAt: new Date().toISOString()
  }
  const recovering = typeof p.host === 'function'
  const existedBefore = typeof p.host !== 'function' && p.host.getCredential(telegramBotId) !== null
  const host = typeof p.host === 'function' ? await p.host(cred) : p.host
  const replace =
    p.input.replaceTelegramBotId !== telegramBotId ? p.input.replaceTelegramBotId : undefined
  const committed = await commitTelegramLink(host, p.updateBot, cred, replace)
  if (committed) {
    const isReconnect =
      existedBefore || committed.hadLink || p.input.replaceTelegramBotId === telegramBotId
    if (!isReconnect) {
      host.applyDefaultSettings(telegramBotId, true)
    } else if (!recovering && cred.canReadAllGroupMessages !== true) {
      host.applyDefaultSettings(telegramBotId, false)
    }
  }
  return committed
    ? { status: 'connected', bot: committed.status }
    : { status: 'auth_error', error: BOT_TELEGRAM_LINK_LIMIT }
}

export async function checkTelegramPrivacy(
  host: TelegramHostService,
  telegramBotId: string
): Promise<ConnectorTelegramCheckPrivacyResult> {
  const client = host.getClient(telegramBotId)
  if (!client) {
    return { status: 'auth_error', error: 'not_connected' }
  }
  try {
    const me = await client.getMe()
    const next = {
      canReadAllGroupMessages: Boolean(me.can_read_all_group_messages),
      canJoinGroups: me.can_join_groups !== false,
      hasTopicsEnabled: Boolean(me.has_topics_enabled)
    }
    await host.updateBotMetadata(telegramBotId, next)
    return { status: 'ok', ...next }
  } catch (error) {
    return {
      status: 'auth_error',
      error: error instanceof TelegramApiError ? error.kind : 'check_failed'
    }
  }
}

export async function disconnectTelegramBot(
  host: TelegramHostService,
  updateBot: UpdateBotFn,
  botId: string,
  telegramBotId: string
): Promise<void> {
  await host.detachBot(telegramBotId)
  await updateBot(botId, (saved) => telegramUnlinkEdit(saved, telegramBotId))
}
