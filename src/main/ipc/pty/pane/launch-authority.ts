import { isRecord } from '../../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { pinnedCodexProviderId } from '../../../../shared/agent-launch/startup/codex-provider-destination'
import type {
  SleepingAgentLaunchConfig,
  TerminalLaunchResult
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { DaemonLaunchNote } from '../../../daemon/protocol/daemon-launch-note-protocol'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { isPtyIncarnationId } from '../../../../shared/terminal/pty/lifecycle/pty-incarnation'

const AGENT_LAUNCH_TOKEN_MAX_LENGTH = 128

export function admitRendererAgentLaunchAuthority(args: {
  launchToken: unknown
  spawnEnv: Record<string, string> | undefined
  launchAgent: unknown
  launchConfig: SleepingAgentLaunchConfig | undefined
  isReattach: boolean
  hasStablePaneOwner: boolean
  incarnationId: unknown
}): { launchToken: string; launchAgent: TuiAgent; launchConfig: SleepingAgentLaunchConfig } | null {
  if (
    args.isReattach ||
    args.hasStablePaneOwner ||
    !args.launchConfig ||
    !isTuiAgent(args.launchAgent) ||
    !isPtyIncarnationId(args.incarnationId) ||
    typeof args.launchToken !== 'string' ||
    args.launchToken.length === 0 ||
    args.launchToken.length > AGENT_LAUNCH_TOKEN_MAX_LENGTH ||
    args.spawnEnv?.ORCA_AGENT_LAUNCH_TOKEN !== args.launchToken
  ) {
    return null
  }
  return {
    launchToken: args.launchToken,
    launchAgent: args.launchAgent,
    launchConfig: args.launchConfig
  }
}

type PaneLaunchDestination = {
  launchAgent?: unknown
  codexProviderId?: string
  launchConfig?: SleepingAgentLaunchConfig
  agentLaunch?: unknown
}

/** A pane may carry its binding on the startup envelope, before the host resolves defaults. */
export function paneLaunchRequestWithProvider(
  request: unknown,
  outer: PaneLaunchDestination
): unknown {
  const codexProviderId = outer.codexProviderId ?? outer.launchConfig?.codexProviderId
  if (
    codexProviderId === undefined ||
    !isRecord(request) ||
    !isRecord(request.launch) ||
    request.launch.agent !== 'codex-third-party' ||
    request.launch.codexProviderId !== undefined
  ) {
    return request
  }
  return { ...request, launch: { ...request.launch, codexProviderId } }
}

export function assertPaneLaunchDestination(
  requested: PaneLaunchDestination,
  effective: PaneLaunchDestination,
  isReattach = false
): void {
  const request = requested.agentLaunch
  const intent = isRecord(request) && isRecord(request.launch) ? request.launch : undefined
  const expectedAgent = requested.launchAgent ?? intent?.agent
  const intentProvider = intent?.codexProviderId
  if (intentProvider !== undefined && typeof intentProvider !== 'string') {
    throw new Error('terminal_create_identity_conflict')
  }
  const actual = pinnedCodexProviderId(
    effective.launchAgent,
    effective.codexProviderId,
    effective.launchConfig?.codexProviderId
  )
  const provided =
    requested.codexProviderId ?? requested.launchConfig?.codexProviderId ?? intentProvider
  if (!expectedAgent && provided === undefined) {
    return
  }
  const expected = pinnedCodexProviderId(
    expectedAgent,
    requested.codexProviderId,
    requested.launchConfig?.codexProviderId,
    intentProvider,
    // Only a new launch may acquire its host's default.
    !isReattach && expectedAgent === 'codex-third-party' ? actual : undefined
  )
  if (
    actual !== expected ||
    (intent?.agent &&
      intent.agent !== expectedAgent &&
      (actual || intent.agent === 'codex-third-party'))
  ) {
    throw new Error('terminal_create_identity_conflict')
  }
}

/** Check the physical launch before a runtime registration or an idempotent retry can replace it. */
export function applyReattachedLaunchIdentity(
  requested: PaneLaunchDestination,
  result: TerminalLaunchResult,
  recorded?: TerminalLaunchResult
): void {
  const agent = result.launchAgent ?? recorded?.launchAgent
  const provider = pinnedCodexProviderId(
    agent,
    result.codexProviderId,
    result.launchConfig?.codexProviderId,
    recorded?.codexProviderId,
    recorded?.launchConfig?.codexProviderId
  )
  assertPaneLaunchDestination(requested, { launchAgent: agent, codexProviderId: provider }, true)
  if (provider && recorded?.launchAgent && recorded.launchAgent !== agent) {
    throw new Error('terminal_create_identity_conflict')
  }
  Object.assign(result, recorded, provider ? { codexProviderId: provider, launchAgent: agent } : {})
}

/** A reattach's binding: its host's launch note, none when the host keeps no notes (an older daemon, SSH). */
export function reattachLaunchBinding(result: {
  isReattach?: boolean
  launchNote?: DaemonLaunchNote | null
}): { reattach?: { launchNote?: DaemonLaunchNote | null } } {
  if (!result.isReattach) {
    return {}
  }
  return { reattach: result.launchNote !== undefined ? { launchNote: result.launchNote } : {} }
}

export function admitProviderReattachLaunchIdentity(args: {
  isReattach?: boolean
  launchAgent?: unknown
  codexProviderId?: string
  incarnationId?: unknown
}): { incarnationId: string; launchAgent: TuiAgent; codexProviderId?: string } | null {
  if (
    !args.isReattach ||
    !isTuiAgent(args.launchAgent) ||
    !isPtyIncarnationId(args.incarnationId)
  ) {
    return null
  }
  return {
    incarnationId: args.incarnationId,
    launchAgent: args.launchAgent,
    ...(args.codexProviderId ? { codexProviderId: args.codexProviderId } : {})
  }
}

export function shouldRefreshNativeClaudeAgentTeamsEnv(args: {
  command?: string
  launchConfig?: SleepingAgentLaunchConfig
}): boolean {
  const capturedCommand = args.launchConfig?.agentCommand?.trim() || args.command?.trim() || ''
  const capturedArgs = args.launchConfig?.agentArgs?.trim() ?? ''
  const capturedLaunch = `${capturedCommand} ${capturedArgs}`.trim()
  return /(^|\s)--teammate-mode(?:=|\s+)auto(?:\s|$)/.test(capturedLaunch)
}
