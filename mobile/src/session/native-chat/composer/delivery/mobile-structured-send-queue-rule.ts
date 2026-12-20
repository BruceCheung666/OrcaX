import { THIRD_PARTY_CODEX } from '../../../../../../src/shared/agent-launch/catalog/agent-destination'
import { validSessionDestination } from '../../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import {
  providerUnavailableMessage,
  providerUpdateMessage
} from '../../../../agents/mobile-codex-providers'
import type { MobileNativeChatSendIntent } from './mobile-native-chat-send'
import { translate } from '../../../../i18n/mobile-i18n'
import { selectAgentSessionCurrentRequests } from '../../../../../../src/shared/agent-session/requests/agent-session-current-requests'
import { isStructuredAgentId } from '../../../../../../src/shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import {
  structuredAgentSessionSendSwitchesAgent,
  structuredAgentSessionSendWire
} from '../../../../../../src/shared/agent-session/requests/structured-agent-session-send-delivery'
import type {
  StructuredAgentSessionSendControl,
  StructuredAgentSessionTargetSelection
} from '../../../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import type { StructuredAgentSessionState } from '../../../../../../src/shared/agent-session/view/live-read/structured-agent-session-reducer'
import {
  structuredAgentSessionFollowUpsQueue,
  structuredAgentSessionQueueEnabled
} from '../../../../../../src/shared/agent-session/view/structured-agent-session-queued-cards'

/** The desktop's rule: the alternate flips the setting first, then the queue's own rules decide. */
export function mobileStructuredSendQueues(
  queueCapable: boolean,
  queueFollowUps: boolean,
  state: Pick<StructuredAgentSessionState, 'items' | 'currentRequests' | 'queuedMessages'>,
  send: { alternate?: boolean; isWorking: boolean; stopping: boolean } = {
    isWorking: false,
    stopping: false
  }
): boolean {
  return (
    queueCapable &&
    structuredAgentSessionQueueEnabled(
      structuredAgentSessionFollowUpsQueue(queueFollowUps, send),
      state,
      selectAgentSessionCurrentRequests(state)
    )
  )
}

export function resolveMobileStructuredSendControl(args: {
  agent: string | null
  codexProviderId?: string
  switchCapable: boolean
  preserveHostStagedTarget?: boolean
  queueCapable: boolean
  queueFollowUps: boolean
  state: Pick<StructuredAgentSessionState, 'items' | 'currentRequests' | 'queuedMessages'>
  alternate?: boolean
  isWorking: boolean
  stopping: boolean
  isOrdinaryComposerSend: boolean
  pinActiveAgent?: boolean
  explicitTarget?: StructuredAgentSessionTargetSelection
  stagedTarget?: StructuredAgentSessionTargetSelection
  captureSelection: () => Pick<StructuredAgentSessionSendControl, 'options' | 'selection'>
}) {
  const { agent, queueCapable, queueFollowUps, state } = args
  const validAgent = agent && isStructuredAgentId(agent) ? agent : undefined
  const active = validAgent
    ? { agent: validAgent, ...(args.codexProviderId && { codexProviderId: args.codexProviderId }) }
    : undefined
  const fallback = args.preserveHostStagedTarget ? undefined : active
  const targetSelection = args.switchCapable
    ? (args.explicitTarget ??
      (args.pinActiveAgent && validAgent
        ? active
        : args.isOrdinaryComposerSend
          ? (args.stagedTarget ?? fallback)
          : undefined))
    : undefined
  const switches = structuredAgentSessionSendSwitchesAgent(
    targetSelection?.agent,
    agent ?? undefined,
    targetSelection?.codexProviderId,
    args.codexProviderId
  )
  const requested = mobileStructuredSendQueues(queueCapable, queueFollowUps, state, args)
    ? ('queue-if-active' as const)
    : undefined
  return {
    ...structuredAgentSessionSendWire({
      requested,
      queueSupported: queueCapable,
      targetSelection,
      currentAgent: agent ?? '',
      currentCodexProviderId: args.codexProviderId
    }),
    ...(switches ? {} : args.captureSelection()),
    ...(args.switchCapable && !switches && validAgent && { optionsAgent: validAgent })
  }
}

export function mobileStructuredDestinationRefusal(
  a: {
    agent: string | null
    codexProviderId?: string
    targetSelection?: StructuredAgentSessionTargetSelection
    preserveHostStagedTarget?: boolean
    hostSupport?: { codexProviders?: boolean; switchProvider?: boolean } | null
  },
  intent?: MobileNativeChatSendIntent
): string | null {
  const { agent, hostSupport } = a
  const switchCapable = hostSupport?.switchProvider === true
  const explicitTarget = intent?.targetSelection ?? intent?.queued?.targetSelection
  const target = explicitTarget ?? a.targetSelection
  if (
    !validSessionDestination(agent, a.codexProviderId) ||
    (target && !validSessionDestination(target.agent, target.codexProviderId)) ||
    ((agent === THIRD_PARTY_CODEX || target?.agent === THIRD_PARTY_CODEX) &&
      intent?.queued &&
      !explicitTarget) ||
    (agent === THIRD_PARTY_CODEX &&
      a.preserveHostStagedTarget &&
      !explicitTarget &&
      !intent?.message &&
      !intent?.usageLimitContinuationOfTurnItemId)
  ) {
    return providerUnavailableMessage()
  }
  if (
    (agent === THIRD_PARTY_CODEX || target?.agent === THIRD_PARTY_CODEX) &&
    (!hostSupport?.codexProviders || !switchCapable)
  ) {
    return providerUpdateMessage()
  }
  if (
    !switchCapable &&
    explicitTarget &&
    structuredAgentSessionSendSwitchesAgent(
      explicitTarget.agent,
      agent ?? undefined,
      explicitTarget.codexProviderId,
      a.codexProviderId
    )
  ) {
    return translate(
      'session.writeNotice.unsupported',
      'This needs a newer Orca on the computer running this chat. Update Orca there, then try again.'
    )
  }
  return null
}
