import { THIRD_PARTY_CODEX } from '../../shared/agent-launch/catalog/agent-destination'
import type {
  Automation,
  AutomationUpdateInput
} from '../../shared/automations/automation-definition'
import type { BotAgentSetup } from '../../shared/bots/bot-agent-setup'
import { assertCliProviderAgent, resolveCliCodexProvider } from '../agents/codex-provider'
import { getPresentStringFlag } from '../arguments/flags'
import type { BotAgentSetupEdit } from '../bots/bot-agent-setup-edit'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'

type Flags = Map<string, string | boolean>

async function selectedProvider(
  client: RuntimeClient,
  flags: Flags,
  agent?: string,
  current?: { agent: string; codexProviderId?: string }
): Promise<string | undefined> {
  const selector = getPresentStringFlag(flags, 'codex-provider')
  assertCliProviderAgent(agent, selector)
  if (agent === THIRD_PARTY_CODEX && current?.agent === agent && selector === undefined) {
    if (!current.codexProviderId) {
      throw new RuntimeClientError(
        'agent_unconfigured',
        'The saved Codex provider is missing. Select one with --codex-provider.'
      )
    }
    return current.codexProviderId
  }
  return resolveCliCodexProvider(client, agent, selector)
}

export async function resolveBotAgentEdit(
  client: RuntimeClient,
  flags: Flags,
  edit: BotAgentSetupEdit | undefined,
  current?: BotAgentSetup
): Promise<BotAgentSetupEdit | undefined> {
  const id = await selectedProvider(
    client,
    flags,
    edit?.kind === 'set' ? edit.agent : undefined,
    current
  )
  return edit?.kind === 'set' && id ? { ...edit, codexProviderId: id } : edit
}

export async function projectAgentSelection(
  client: RuntimeClient,
  flags: Flags,
  agentId: Automation['agentId'] | undefined,
  current?: Automation
): Promise<Pick<AutomationUpdateInput, 'codexProviderId' | 'launchSetupPatch'>> {
  const model = getPresentStringFlag(flags, 'model')
  const effort = getPresentStringFlag(flags, 'effort')
  if (model !== undefined || effort !== undefined) {
    if ((agentId ?? current?.agentId) !== THIRD_PARTY_CODEX) {
      throw new RuntimeClientError(
        'invalid_argument',
        '--model and --effort require --bot or Third-party Codex.'
      )
    }
    if (flags.has('extra-agent-args')) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Choose --extra-agent-args or --model and --effort.'
      )
    }
  }
  const codexProviderId = await selectedProvider(
    client,
    flags,
    agentId,
    current && { agent: current.agentId, codexProviderId: current.codexProviderId }
  )
  return {
    ...(codexProviderId ? { codexProviderId } : {}),
    ...(model || effort
      ? {
          launchSetupPatch: {
            choices: {
              ...(model ? { model } : {}),
              ...(effort ? { options: { effort } } : {})
            }
          }
        }
      : {})
  }
}
