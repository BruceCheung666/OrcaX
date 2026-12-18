import { selectedCodexModel } from '../../../../shared/agent-accounts/codex/codex-profiles'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { isAgentStatusHooksEnabledForAgent } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { structuredLaunchSeedOptions } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import {
  boundCodexProfileId,
  codexProfileHome,
  codexProfileTranscriptId,
  requireCodexProfile
} from '../../../codex/profiles/codex-profile-home'
import {
  codexProfileSecret,
  prepareCodexProfileHome,
  verifyCodexProfileHome
} from '../../../codex/profiles/codex-profile-launch'
import {
  applyStructuredChatWorkspaceTrust,
  structuredChatWorkspaceTrustDecision
} from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { structuredAgentCliSourceFromEvidence } from '../../../native-chat/conversation-adoption/structured-agent-cli-source'
import type { CodexPreparedLaunchAccount } from '../../../codex/structured/launch/codex-structured-launch-account'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { StructuredAgentSessionCreateIntentInput } from '../../agent-session/ownership/structured-agent-session-create-adoption'

export function validateProfileCreate(input: StructuredAgentSessionCreateIntentInput): void {
  if (
    input.codexProfileId !== undefined &&
    (input.agent !== 'codex' || input.forkFrom || input.resumeFrom)
  ) {
    throw agentSessionRefusalError('agent_session_operation_invalid', {
      reason: 'requestMalformed'
    })
  }
}

export function resolveChatCodexProfileId(
  input: StructuredAgentSessionCreateIntentInput,
  workspaceId: string
): string | undefined {
  if (input.agent !== 'codex' || !input.resumeFrom?.cliSource) {
    return input.codexProfileId
  }
  const evidence = input.structuredAgentCliSourceEvidence
  if (
    !evidence ||
    !('rows' in evidence) ||
    !evidence.rows.some(
      (row) =>
        row.paneKey === input.resumeFrom?.cliSource?.paneKey &&
        row.providerSession?.transcriptPath &&
        codexProfileTranscriptId(row.providerSession.transcriptPath)
    )
  ) {
    return undefined
  }
  const source = structuredAgentCliSourceFromEvidence({
    agent: input.agent,
    resumeFrom: input.resumeFrom,
    workspaceId,
    evidence
  })
  return source.kind === 'matched' && source.transcriptPath
    ? codexProfileTranscriptId(source.transcriptPath)
    : undefined
}

export async function structuredChatSeed(
  input: StructuredAgentSessionCreateIntentInput,
  settings: ReturnType<RuntimeStore['getSettings']>,
  id = input.codexProfileId
) {
  const seed = structuredLaunchSeedOptions(
    {
      ...settings,
      agentLaunchChoices: input.resumeFrom || id ? undefined : settings.agentLaunchChoices
    },
    input.agent
  )
  if (id === undefined) {
    return { options: seed }
  }
  const profile = requireCodexProfile(settings, id)
  await codexProfileSecret(profile)
  if (input.resumeFrom && !profile.linked) {
    await verifyCodexProfileHome(codexProfileHome(id))
  }
  const permission = seed?.[AGENT_CHAT_PERMISSION_MODE_OPTION_ID]
  return {
    profileHome: { variable: 'CODEX_HOME', path: codexProfileHome(id), codexProfileId: id },
    options: {
      ...(permission ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permission } : {}),
      model: selectedCodexModel(profile, input.codexProfileModel)
    }
  }
}

export function chatProfileId(record: AgentSessionRecord): string | undefined {
  return record.provider === 'codex' ? boundCodexProfileId(record.accountHome) : undefined
}

export async function prepareProfileChat(
  id: string,
  record: AgentSessionRecord,
  workspacePath: string,
  store: RuntimeStore
): Promise<CodexPreparedLaunchAccount> {
  const settings = store.getSettings()
  const profile = requireCodexProfile(settings, id)
  const codexHome = await prepareCodexProfileHome(profile, {
    hooks: isAgentStatusHooksEnabledForAgent(settings, 'codex')
  })
  if (!profile.linked) {
    await applyStructuredChatWorkspaceTrust('codex', {
      workspacePath,
      launchEnv: { CODEX_HOME: codexHome },
      wslDistro: null,
      codexHome,
      settings,
      repoDecision: structuredChatWorkspaceTrustDecision(record.location, store)
    })
  }
  return { home: record.accountHome, route: 'unknown', profile }
}
