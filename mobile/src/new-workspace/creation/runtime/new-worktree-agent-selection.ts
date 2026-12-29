import { THIRD_PARTY_CODEX } from '../../../../../src/shared/agent-launch/catalog/agent-destination'
import {
  hasMobileProvider,
  providerUnavailableMessage
} from '../../../agents/mobile-codex-providers'
import { isMobileTuiAgentEnabled } from '../../../agents/mobile-tui-agents'
import * as createCopy from './new-workspace-create-copy'
import type { CodexProvidersSettings } from '../../../../../src/shared/agent-accounts/codex/codex-providers'
import type { ExecutionHostId } from '../../../../../src/shared/execution-host/execution-host'
import type { TuiAgent } from '../../../../../src/shared/agent-launch/catalog/tui-agent'
import { MOBILE_AGENT_CATALOG } from '../../../agents/mobile-agent-catalog'
import {
  normalizeWorkspaceAgent,
  pickWorkspaceAgent,
  resolveWorkspaceAgentSelection
} from '../workspace-agent-selection'

export type NewWorktreeRuntimeSettings = CodexProvidersSettings & {
  defaultTuiAgent?: TuiAgent | 'blank' | null
  defaultWorktreeHostId?: ExecutionHostId | null
  disabledTuiAgents?: TuiAgent[]
}

export type NewWorktreeAgentOption = {
  id: TuiAgent | '__blank__'
  codexProviderId?: string
  label: string
  faviconDomain?: string
}

const NEW_WORKTREE_AGENT_OPTIONS: NewWorktreeAgentOption[] = MOBILE_AGENT_CATALOG

// useNewWorkspaceAgentSelection names it in the UI language.
export const NEW_WORKTREE_BLANK_AGENT: NewWorktreeAgentOption = { id: '__blank__', label: '' }

export function newWorktreeAgentOptionFor(id: string | null | undefined): NewWorktreeAgentOption {
  if (id === 'blank' || id === '__blank__') {
    return NEW_WORKTREE_BLANK_AGENT
  }
  return NEW_WORKTREE_AGENT_OPTIONS.find((agent) => agent.id === id) ?? NEW_WORKTREE_BLANK_AGENT
}

export function pickPreferredNewWorktreeAgent(
  settings: NewWorktreeRuntimeSettings | null,
  detectedAgentIds: Set<string> | null
): NewWorktreeAgentOption {
  return newWorktreeAgentOptionFor(
    pickWorkspaceAgent(
      {
        defaultTuiAgent: settings?.defaultTuiAgent,
        disabledTuiAgents: settings?.disabledTuiAgents
      },
      detectedAgentIds
    )
  )
}

export function resolveNewWorktreeAgentSelection({
  visible,
  selectedAgent,
  agentOverridden,
  runtimeSettings,
  detectedAgentIds
}: {
  visible: boolean
  selectedAgent: NewWorktreeAgentOption
  agentOverridden: boolean
  runtimeSettings: NewWorktreeRuntimeSettings | null
  detectedAgentIds: Set<string> | null
}): { selectedAgent: NewWorktreeAgentOption; agentOverridden: boolean } {
  const agent = normalizeWorkspaceAgent(selectedAgent.id)
  const resolved = resolveWorkspaceAgentSelection({
    selectionActive: visible,
    settings: {
      defaultTuiAgent: runtimeSettings?.defaultTuiAgent,
      disabledTuiAgents: runtimeSettings?.disabledTuiAgents
    },
    detectedAgentIds,
    agent,
    overridden: agentOverridden
  })
  return {
    selectedAgent:
      resolved.agent === agent ? selectedAgent : newWorktreeAgentOptionFor(resolved.agent),
    agentOverridden: resolved.overridden
  }
}

export function checkNewWorktreeDestination(
  selected: NewWorktreeAgentOption,
  settings: NewWorktreeRuntimeSettings | null,
  detected: Set<string> | null
): { message: string; replacement?: NewWorktreeAgentOption } | null {
  if (selected.id === '__blank__') {
    return null
  }
  const enabled = isMobileTuiAgentEnabled(selected.id, settings?.disabledTuiAgents)
  if (
    selected.id === THIRD_PARTY_CODEX &&
    (!enabled || !hasMobileProvider(settings ?? undefined, selected.codexProviderId))
  ) {
    return { message: providerUnavailableMessage() }
  }
  return enabled
    ? null
    : {
        message: createCopy.selectedAgentDisabledMessage(),
        replacement: pickPreferredNewWorktreeAgent(settings, detected)
      }
}
