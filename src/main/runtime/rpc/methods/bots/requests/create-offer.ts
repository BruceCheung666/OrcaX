// `orca bot create --offer`: a bot proposes a new bot, and Orca puts a card in its chat. Nothing is
// created until the owner presses Create bot on it.
import { randomUUID } from 'node:crypto'
import type { AgentJournalPlainStatusItem } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { AGENT_SESSION_TURN_NOTICE_PRESENTATION } from '../../../../../../shared/agent-session/journal/agent-session-turn-notice'
import { piModelOptionIdRefusal } from '../../../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-pi'
import { parseBotAvatar, randomMascotAvatar } from '../../../../../../shared/bot-avatar'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { botOfferProviderId } from '#shared/bots/bot-offer-providers'
import { botProviderBinding } from '../../../../../bots/bot-agent-destination'
import {
  BOT_CREATE_OFFER_DESTINATION_FRAME_KIND,
  botCreateOfferBody,
  botCreateOfferRunText,
  botCreateOfferText,
  type BotCreateOfferRecord
} from '../../../../../../shared/bots/create/bot-proposal'
import { BotCreateOfferRequest } from '../../../../../../shared/rpc-contract/bots-params'
import { botOfSession } from '../../../../../bots/chats/bot-session-tabs'
import { LOOK_AROUND_REFUSAL } from '../../../../../bots/bot-look-around-policy'
import { refuseBotGroupRoomCard } from '../../../../../bots/groups/bot-group-session-access'
import { getStructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  boundPayload,
  PROVIDER_FRAME_PAYLOAD_LIMITS
} from '../../../../../native-chat/agent-session-journal/item-lifecycle/journal-payload-bounds'
import { defineMethod, InvalidArgumentError } from '../../../core'

import { checkBotOfferDestination } from '../../bots-create-offer-destination'

function remoteBotOfferBody(
  offer: BotCreateOfferRecord,
  botName: string
): AgentJournalPlainStatusItem {
  const payload = boundPayload(JSON.stringify(offer), PROVIDER_FRAME_PAYLOAD_LIMITS)
  if (payload.truncated) {
    throw new InvalidArgumentError('This remote bot offer is too long to save.')
  }
  // The notice envelope keeps the chat readable and the offer inert on older builds.
  return {
    kind: 'status',
    text: botCreateOfferText(offer, botName),
    presentation: AGENT_SESSION_TURN_NOTICE_PRESENTATION,
    providerFrame: { provider: 'orca', kind: BOT_CREATE_OFFER_DESTINATION_FRAME_KIND, payload }
  }
}

export const BOT_CREATE_OFFER_METHOD = defineMethod({
  name: 'bots.createOffer',
  permission: 'workspace',
  share: 'not-shared',
  callers: { phone: 'refused', teammate: 'refused' },
  params: BotCreateOfferRequest,
  handler: async (
    { callerSessionId, on, providerInstallationId, ...proposal },
    { runtime, pairedDeviceId }
  ) => {
    runtime.parts.bots.records.assertEnabled()
    // A session id names a chat only on its own host.
    const bot =
      pairedDeviceId === undefined
        ? botOfSession(runtime.parts.bots.records, callerSessionId)
        : null
    if (!bot) {
      throw new InvalidArgumentError("Run this from a bot's chat.")
    }
    if (runtime.parts.bots.lookAround.botOfLook(callerSessionId)) {
      throw new InvalidArgumentError(LOOK_AROUND_REFUSAL)
    }
    const wanted = proposal.name.toLowerCase()
    if (
      on === undefined &&
      runtime.parts.bots.records.list().some((entry) => entry.name.toLowerCase() === wanted)
    ) {
      return {
        offered: false,
        message: `Your owner already has a bot named ${proposal.name}; no card was shown. Pick another name.`
      }
    }
    refuseBotGroupRoomCard(callerSessionId)
    const host = getStructuredAgentSessionHost()
    // Null for a session this host doesn't run.
    const chat = await host?.captureAgentStartDestination(callerSessionId)
    if (!host || !chat) {
      throw new InvalidArgumentError('Run this from your chat in Orca.')
    }
    const agent = proposal.agent ?? bot.agent
    const model = proposal.launch?.model
    const refusal = agent === 'pi' && model ? piModelOptionIdRefusal(model) : undefined
    if (refusal) {
      throw new InvalidArgumentError(refusal)
    }
    const remote =
      on === undefined ? null : await checkBotOfferDestination(runtime, on, proposal.name, agent)
    if (remote?.nameTaken) {
      return {
        offered: false,
        message: `${remote.destination.label} already has a bot named ${proposal.name}; no offer was shown. Pick another name.`
      }
    }
    if (
      (providerInstallationId && providerInstallationId !== remote?.destination.installationId) ||
      (proposal.codexProviderId && agent !== THIRD_PARTY_CODEX)
    ) {
      throw new InvalidArgumentError(
        'This Codex provider selection belongs to another destination.'
      )
    }
    const codexProviderId =
      agent !== THIRD_PARTY_CODEX
        ? undefined
        : remote
          ? botOfferProviderId(remote.codexProviderChoices, proposal.codexProviderId)
          : botProviderBinding(
              runtime.parts.host.requireStore().getSettings(),
              { agent, codexProviderId: proposal.codexProviderId },
              proposal.agent ? undefined : bot
            ).codexProviderId
    const mascot = parseBotAvatar(randomMascotAvatar(null))
    const offeredAt = Date.now()
    const offerId = randomUUID()
    const offer = {
      botId: bot.id,
      offerId,
      proposal: {
        ...proposal,
        ...(proposal.launch || codexProviderId ? { agent } : {}),
        ...(codexProviderId ? { codexProviderId } : {}),
        ...(mascot?.kind === 'mascot' ? { mascot: mascot.id } : {})
      },
      offeredAt
    }
    const appended = await host.appendAgentStart(
      chat,
      {
        body: remote
          ? remoteBotOfferBody(
              { ...offer, proposal: { ...offer.proposal, agent, destination: remote.destination } },
              bot.name
            )
          : botCreateOfferBody(offer, bot.name),
        messageId: `bot-create-offer:${offerId}`
      },
      offeredAt
    )
    if (remote) {
      if (!appended) {
        throw new InvalidArgumentError('Your asking chat changed before the offer could be shown.')
      }
      return {
        offered: true,
        message: `Your owner now sees an offer for ${proposal.name} on ${remote.destination.label}${proposal.launch || codexProviderId ? ` (${botCreateOfferRunText(offer.proposal)})` : ''}. Accepting it requires remote bot creation support.`
      }
    }
    const setup = botCreateOfferRunText(offer.proposal)
    const agentLabel = setup ? ` on ${setup}` : ''
    return {
      offered: true,
      message: `Your owner now sees a card proposing ${proposal.name}${agentLabel}. Nothing is created until they press Create bot; if they create it, it starts with this purpose in its SOUL.md${proposal.worktrees?.length ? ' and takes over those workspaces' : ''}.`
    }
  }
})
