import { AgentSessionRefusalError } from '../../../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { THIRD_PARTY_CODEX } from '../../../../../../shared/agent-launch/catalog/agent-destination'
import { seededPermissionMode } from '../../../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../../../shared/agent-launch/permissions/agent-chat-permission-mode-option-id'
import type { AgentSessionAttachParams } from '../../../../../native-chat/agent-session-wire/acquisition/structured-agent-session-attach'
import type { StructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import {
  codexProviderChoiceRefusal,
  structuredAgentSessionOptionOverridesRefusal
} from '../../../../../native-chat/agent-session-wire/options/structured-agent-session-option-intent'
import { computeAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import type { AgentSessionMutationEnvelope } from '../../../../../../shared/agent-session/agent-session-wire'
import type {
  StructuredAgentSessionResumeSource,
  StructuredAgentSessionFirstMessage
} from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-create'

/** New creates keep the immutable client intent in the ledger; legacy creates keep attach identity. */
export function structuredAgentSessionCreateIntentFingerprint(params: {
  envelope: AgentSessionMutationEnvelope
  worktree: string
  agent: string
  codexProviderId?: string
  forkFrom?: { sessionId: string; throughItemId: string }
  resumeFrom?: StructuredAgentSessionResumeSource
  tabId?: string
  firstMessage?: StructuredAgentSessionFirstMessage
  optionsMode?: 'replace-model-selection'
  options?: Readonly<Record<string, string>>
  userConversationName?: string
}): string {
  return computeAgentSessionPayloadFingerprint({
    method: 'agentSession.create',
    sessionId: params.envelope.sessionId,
    fields: {
      worktree: params.worktree,
      agent: params.agent,
      codexProviderId: params.codexProviderId,
      resumeFrom: params.resumeFrom,
      forkFrom: params.forkFrom,
      tabId: params.tabId,
      firstMessage: params.firstMessage,
      optionsMode: params.optionsMode,
      options: params.options,
      userConversationName: params.userConversationName
    }
  })
}

export function resolveStructuredCreateOptions(
  host: StructuredAgentSessionHost,
  resolved: AgentSessionAttachParams,
  args: Parameters<typeof structuredAgentSessionCreateIntentFingerprint>[0],
  atRest: boolean,
  replay: boolean
) {
  if (atRest && args.options) {
    const refusal = structuredAgentSessionOptionOverridesRefusal(
      host.deps.agents,
      args.agent,
      args.options
    )
    if (refusal) {
      throw new AgentSessionRefusalError(refusal)
    }
  }
  // Fingerprint explicit picks, never replay-varying defaults; explicit options replace saved seeds, while permission default stays chat-owned.
  const overlays = atRest
    ? args.optionsMode !== 'replace-model-selection'
    : Object.keys(args.options ?? {}).every((id) => id === AGENT_CHAT_PERMISSION_MODE_OPTION_ID)
  const picked = args.options
    ? overlays
      ? { ...resolved.options, ...args.options }
      : {
          ...seededPermissionMode(resolved.options),
          ...(resolved.agent === THIRD_PARTY_CODEX && resolved.options?.model
            ? { model: resolved.options.model }
            : {}),
          ...args.options
        }
    : resolved.options
  if (resolved.agent === THIRD_PARTY_CODEX && !replay) {
    for (const model of new Set([picked?.model, args.firstMessage?.selection?.model])) {
      const refusal = codexProviderChoiceRefusal(
        host.deps.codexProviderSettings,
        resolved.agent,
        resolved.codexProviderId,
        model
      )
      if (refusal) {
        throw new AgentSessionRefusalError(refusal)
      }
    }
  }
  return picked
}
