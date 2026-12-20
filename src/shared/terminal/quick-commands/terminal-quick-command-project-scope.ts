import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../execution-host/execution-host'
import type { ProjectHostSetup } from '../../project/project-types'
import {
  getTerminalQuickCommandScope,
  isQuickCommandExecutionHostId
} from './terminal-quick-commands'
import type { TerminalQuickCommand } from './terminal-quick-command-types'

export type TerminalQuickCommandProjectSetup = Pick<
  ProjectHostSetup,
  'hostId' | 'projectId' | 'repoId'
>

type TerminalQuickCommandProjectContext = {
  commandHostId: ExecutionHostId
  projectHostSetups: readonly TerminalQuickCommandProjectSetup[]
  targetHostId: ExecutionHostId
  targetRepoId: string | null
}

export function terminalQuickCommandMatchesHost(
  command: TerminalQuickCommand,
  commandHostId: ExecutionHostId,
  targetHostId: ExecutionHostId
): boolean {
  if (command.action !== 'agent-prompt' || command.agent !== 'codex-third-party') {
    return true
  }
  if (!isQuickCommandExecutionHostId(command.executionHostId)) {
    return false
  }
  // A paired host's own environment IDs have no meaning on another desktop.
  return command.executionHostId === LOCAL_EXECUTION_HOST_ID
    ? targetHostId === commandHostId
    : commandHostId === LOCAL_EXECUTION_HOST_ID && targetHostId === command.executionHostId
}

type ProjectResolution =
  | { kind: 'resolved'; projectId: string }
  | { kind: 'ambiguous' }
  | { kind: 'unknown' }

function resolveProject(
  setups: TerminalQuickCommandProjectContext['projectHostSetups'],
  hostId: ExecutionHostId,
  repoId: string,
  allowAnyHostFallback: boolean
): ProjectResolution {
  const hostMatches = setups.filter((setup) => setup.hostId === hostId && setup.repoId === repoId)
  // Why: commands belong to a settings host, while its repo can execute through that host's SSH.
  const candidates =
    hostMatches.length > 0 || !allowAnyHostFallback
      ? hostMatches
      : setups.filter((s) => s.repoId === repoId)
  const projectIds = new Set(candidates.map((setup) => setup.projectId))
  if (projectIds.size === 0) {
    return { kind: 'unknown' }
  }
  if (projectIds.size > 1) {
    return { kind: 'ambiguous' }
  }
  return { kind: 'resolved', projectId: [...projectIds][0] }
}

export function terminalQuickCommandMatchesWorkspaceProject(
  command: TerminalQuickCommand,
  context: TerminalQuickCommandProjectContext
): boolean {
  if (!terminalQuickCommandMatchesHost(command, context.commandHostId, context.targetHostId)) {
    return false
  }
  const scope = getTerminalQuickCommandScope(command)
  if (scope.type === 'global') {
    return true
  }
  if (context.targetRepoId === null) {
    return false
  }
  if (context.commandHostId === context.targetHostId && scope.repoId === context.targetRepoId) {
    return true
  }

  const commandProject = resolveProject(
    context.projectHostSetups,
    context.commandHostId,
    scope.repoId,
    true
  )
  const targetProject = resolveProject(
    context.projectHostSetups,
    context.targetHostId,
    context.targetRepoId,
    false
  )
  if (commandProject.kind === 'ambiguous' || targetProject.kind === 'ambiguous') {
    return false
  }
  if (commandProject.kind === 'resolved' && targetProject.kind === 'resolved') {
    return commandProject.projectId === targetProject.projectId
  }
  return scope.repoId === context.targetRepoId
}
