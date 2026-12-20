import {
  getTerminalQuickCommandScope,
  isTerminalAgentQuickCommand
} from '../../../../shared/terminal/quick-commands/terminal-quick-commands'
import type {
  TerminalQuickCommand,
  TerminalQuickCommandScope
} from '../../../../shared/terminal/quick-commands/terminal-quick-command-types'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'

export function createTerminalQuickCommandDraft(
  scope: TerminalQuickCommandScope = { type: 'global' }
): TerminalQuickCommand {
  return {
    id: `quick-command-${createBrowserUuid()}`,
    label: '',
    command: '',
    appendEnter: true,
    scope
  }
}

export type TerminalQuickCommandDialogAction = 'terminal-command' | 'agent-prompt'

export type TerminalQuickCommandDialogDraftMemory = {
  terminalCommand: string
  terminalAppendEnter: boolean
  agent: TuiAgent
  codexProviderId?: string
  executionHostId?: ExecutionHostId
  agentPrompt: string
}

export function createTerminalQuickCommandDialogDraftMemory(
  command: TerminalQuickCommand,
  fallbackAgent: TuiAgent
): TerminalQuickCommandDialogDraftMemory {
  if (isTerminalAgentQuickCommand(command)) {
    return {
      terminalCommand: '',
      terminalAppendEnter: true,
      agent: command.agent,
      ...(command.codexProviderId
        ? { codexProviderId: command.codexProviderId, executionHostId: command.executionHostId }
        : {}),
      agentPrompt: command.prompt
    }
  }
  return {
    terminalCommand: command.command,
    terminalAppendEnter: command.appendEnter,
    agent: fallbackAgent,
    agentPrompt: ''
  }
}

export function rememberTerminalQuickCommandDialogDraft(
  memory: TerminalQuickCommandDialogDraftMemory,
  draft: TerminalQuickCommand
): TerminalQuickCommandDialogDraftMemory {
  if (isTerminalAgentQuickCommand(draft)) {
    return {
      ...memory,
      agent: draft.agent,
      codexProviderId: draft.codexProviderId,
      executionHostId: draft.executionHostId,
      agentPrompt: draft.prompt
    }
  }
  return {
    ...memory,
    terminalCommand: draft.command,
    terminalAppendEnter: draft.appendEnter
  }
}

export function switchTerminalQuickCommandDialogAction(
  draft: TerminalQuickCommand,
  action: TerminalQuickCommandDialogAction,
  memory: TerminalQuickCommandDialogDraftMemory
): {
  draft: TerminalQuickCommand
  memory: TerminalQuickCommandDialogDraftMemory
} {
  const nextMemory = rememberTerminalQuickCommandDialogDraft(memory, draft)
  const base = {
    id: draft.id,
    label: draft.label,
    scope: getTerminalQuickCommandScope(draft)
  }

  // Action modes retain independent drafts; switching must not convert command text into an agent prompt.
  if (action === 'agent-prompt') {
    return {
      memory: nextMemory,
      draft: {
        ...base,
        action: 'agent-prompt',
        agent: nextMemory.agent,
        ...(nextMemory.codexProviderId
          ? {
              codexProviderId: nextMemory.codexProviderId,
              executionHostId: nextMemory.executionHostId
            }
          : {}),
        prompt: nextMemory.agentPrompt
      }
    }
  }

  return {
    memory: nextMemory,
    draft: {
      ...base,
      action: 'terminal-command',
      command: nextMemory.terminalCommand,
      appendEnter: nextMemory.terminalAppendEnter
    }
  }
}
