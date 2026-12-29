import type { TuiAgent } from '#shared/agent-launch/catalog/tui-agent'
import { analyzeChoiceArgs } from '#shared/agent-launch/choices/agent-choice-args-analysis'
import { agentLaunchQuotingShell } from '#shared/agent-launch/startup/agent-launch-runtime'
import type { AgentProviderSessionMetadata } from '#shared/agent-session/lifecycle/agent-session-resume'
import type { TerminalWorkspaceLaunchScope } from '../orchestration/terminal-authority/structured-sessions/runtime-legacy-worker-terminal-recovery-types'
import type { RpcContext } from '../rpc/core'
import { resolveAgentLaunchRuntime } from '../terminal/launch/agent-launch-scope-runtime'

/** The live session can change its model or permissions after launch. */
export function terminalForkOptions(input: {
  runtime: RpcContext['runtime']
  workspace: TerminalWorkspaceLaunchScope
  paneKey: string
  launchToken?: string
  agent: TuiAgent
  model?: string
  providerSession: AgentProviderSessionMetadata
}): Record<string, string> {
  const { runtime, workspace, paneKey, agent, model, providerSession } = input
  const options: Record<string, string> = { permissionMode: 'own' }
  const config = runtime.parts.launches.getLaunchStatementForPaneKey(
    paneKey,
    { agentType: agent, providerSession, launchToken: input.launchToken },
    true
  )
  if (config) {
    const shell = agentLaunchQuotingShell(
      resolveAgentLaunchRuntime(runtime.parts.host.requireStore(), workspace, undefined, agent)
    )
    const choices = analyzeChoiceArgs(agent, config.agentCommand ?? config.agentArgs, [shell])
    for (const { key, value } of choices.occurrences) {
      if (
        key === 'model' ||
        key === 'effort' ||
        key === 'permissionMode' ||
        key === 'serviceTier'
      ) {
        options[key] = value
      }
    }
  }
  if (model) {
    options.model = model
  }
  if (providerSession.effort) {
    options.effort = providerSession.effort
  }
  if (agent === 'claude' && providerSession.permissionMode) {
    const mode = providerSession.permissionMode
    options.permissionMode =
      mode === 'bypassPermissions'
        ? 'full-access'
        : mode === 'acceptEdits'
          ? 'accept-edits'
          : mode === 'auto'
            ? 'auto'
            : 'ask'
    if (mode === 'plan') {
      options.interactionMode = 'plan'
    }
  }
  return options
}
