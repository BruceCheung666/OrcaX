import {
  THIRD_PARTY_CODEX,
  bindAgentDestination
} from '../../../../shared/agent-launch/catalog/agent-destination'
import type { StructuredAgentSessionCreateIntentInput } from '../../agent-session/ownership/structured-agent-session-create-adoption'
import { getStructuredAgentSessionHost } from '../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { resolveCodexProvider } from '../../../../shared/agent-accounts/codex/codex-providers'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import { OrcaRuntimeWithStructuredResumeFolderCheck } from './structured-session-resume-folder-check'
import { structuredAgentCreateSupportAt } from '../../agent-session/launch/structured-agent-create-support-at'
import type { StructuredAgentCreateSupportOptions } from '../../agent-session/launch/structured-agent-create-support-at'
import { structuredAgentRuntimeMetadata } from '../../agent-session/installation/structured-agent-runtime-metadata'
import { structuredLaunchSeedOptions } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'

export abstract class OrcaRuntimeWithStructuredSessionLaunchOptions extends OrcaRuntimeWithStructuredResumeFolderCheck {
  /** A workspace, or a repo a workspace is about to be created in, which runs where the repo does. */
  async getStructuredAgentSessionCreateSupport(
    place: string | { repo: string },
    agent: StructuredAgentId,
    options?: StructuredAgentCreateSupportOptions
  ): ReturnType<typeof structuredAgentCreateSupportAt> {
    const codexProviderId = options?.codexProviderId
    if (
      agent === THIRD_PARTY_CODEX &&
      ((!codexProviderId && options?.resumesConversation) ||
        !resolveCodexProvider(this.requireStore().getSettings(), codexProviderId))
    ) {
      return { supported: false, reason: 'agent' }
    }
    const accountHome = () =>
      this.resolveStructuredAgentAccountHome(agent, 'read', { codexProviderId })
    const at = { ...options, agent, runtime: this, accountHome }
    if (typeof place === 'string') {
      const target = () => this.resolveRuntimeFileTarget(place)
      const location = await this.resolveStructuredAgentSessionLocation(place)
      return structuredAgentCreateSupportAt({
        ...at,
        location,
        workspacePath: async () => (await target()).worktree.path
      })
    }
    const repo = await this.resolveRepoSelector(place.repo)
    const location = this.structuredAgentSessionLocationForRepo(repo)
    return structuredAgentCreateSupportAt({ ...at, location, workspacePath: async () => repo.path })
  }

  /** Use this runtime's registered definition to pin account home; reads/create must not install the host just to inspect it. */
  protected requireRegisteredStructuredAgent(agent: StructuredAgentId) {
    const definition = structuredAgentRuntimeMetadata(agent)?.definition
    if (!definition) {
      throw agentSessionRefusalError('structured_agent_session_unsupported', {
        reason: 'hostUnsupported'
      })
    }
    return definition
  }

  /** Share new-chat selection between create and createSupport so client pickers show what create will run. */
  structuredAgentSessionLaunchSeedOptions(
    agent: StructuredAgentId,
    source: 'chat' | 'configured' = 'configured',
    codexProviderId?: string
  ): Record<string, string> | undefined {
    const settings = this.requireStore().getSettings()
    if (agent === THIRD_PARTY_CODEX) {
      const provider = resolveCodexProvider(settings, codexProviderId)
      if (!provider) {
        return undefined
      }
      return {
        ...structuredLaunchSeedOptions(
          { ...settings, agentLaunchChoices: undefined },
          agent,
          source
        ),
        model: provider.model
      }
    }
    return structuredLaunchSeedOptions(settings, agent, source)
  }

  protected bindStructuredSessionDestination(
    input: StructuredAgentSessionCreateIntentInput
  ): StructuredAgentSessionCreateIntentInput {
    if (input.agent === THIRD_PARTY_CODEX) {
      const store = getStructuredAgentSessionHost()?.deps.store
      const prior = store?.getRecord(input.envelope.sessionId)
      const source = prior ?? (input.forkFrom ? store?.getRecord(input.forkFrom.sessionId) : null)
      const id = input.codexProviderId ?? source?.codexProviderId
      if (
        (!id && (prior || input.forkFrom || input.resumeFrom)) ||
        (source && (source.provider !== input.agent || source.codexProviderId !== id))
      ) {
        throw agentSessionRefusalError('agent_session_conflict', { reason: 'identityMismatch' })
      }
      return {
        ...input,
        ...bindAgentDestination(this.requireStore().getSettings(), input.agent, id)
      }
    } else if (input.codexProviderId !== undefined) {
      throw agentSessionRefusalError('agent_session_operation_invalid', {
        reason: 'requestMalformed'
      })
    }
    return input
  }
}
