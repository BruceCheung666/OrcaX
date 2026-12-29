import { IsolatedPluginMcp } from '../../../mcp-servers/terminal/isolated-plugin-mcp'
import type { CodexProvidersSettings } from '#shared/agent-accounts/codex/codex-providers'
import { codexProviderPlanEnv } from '#shared/agent-launch/startup/codex-provider-plan-env'
import { CodexProviderTerminalError } from '#shared/agent-launch/startup/codex-provider-terminal-errors'
import { pinnedCodexProviderId } from '#shared/agent-launch/startup/codex-provider-destination'
import type { SleepingAgentLaunchConfig } from '#shared/agent-session/lifecycle/agent-session-resume'
import { PLUGIN_HOOK_SPECS } from '../../../../shared/plugins/events/plugin-hook-payloads'
import { physicalWorkspaceOf } from '../../../../shared/workspace/identity/person-workspace-key'
import { isRestoreSpawnIntent } from '../../../../shared/terminal/pty/admission/spawn-admission-contract'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { workspaceKindForWorktreeId } from '../../../../shared/agent-launch/contracts/workspace-launch-kind'
import { pluginHookWanted, runPluginHook } from '../../../plugins/hooks/plugin-hook-dispatch'
import { assertLegacyAiVaultResumeCommandAllowed } from '../../../ai-vault/structured-sessions/structured-session-ownership'
import { addWslEnvKeys } from '../../../../shared/shell/wsl/wsl-env'
import { isWslUncPath } from '../../../../shared/file-access/wsl-paths'
import { splitWorktreeIdForFilesystem } from '../../../../shared/worktree/id'
import { isWslShellName } from '../../../../shared/shell/launch/local-windows-terminal-runtime'
import type { ChatHostRuntime } from '../../../runtime/session-tabs/chat/structured-chat-host-contract'
import { getWslContextFromWorktreeId } from '../../../providers/local-pty/local-pty-launch-context'

type AgentSpawnArgs = {
  launchAgent?: TuiAgent
  codexProviderId?: string
  launchConfig?: SleepingAgentLaunchConfig
  command?: string
  cwd?: string
  shellOverride?: string
  connectionId?: string | null
  env?: Record<string, string>
  worktreeId?: string
  preAllocatedHandle?: string
  spawnIntent?: unknown
  resumeOrigin?: unknown
  resumeProviderSession?: unknown
}

/**
 * `agent.launch.before` at the one place every agent terminal starts (window, runtime, CLI,
 * automation, orchestration), before the spawn goes to its host, so SSH, WSL and daemon terminals
 * are decided on this Orca. Restores and resumes are not launches. Throws PluginHookDeniedError.
 */
export async function applyAgentLaunchPluginHook<Args extends AgentSpawnArgs>(
  args: Args,
  runtime: ChatHostRuntime | undefined,
  getSettings?: () => CodexProvidersSettings | undefined
): Promise<{ args: Args; pluginMcp?: IsolatedPluginMcp }> {
  const { launchAgent, command } = args
  const codexProviderId = pinnedCodexProviderId(
    launchAgent,
    args.codexProviderId,
    args.launchConfig?.codexProviderId
  )
  if (codexProviderId) {
    if (args.connectionId) {
      throw new CodexProviderTerminalError('unsupportedHost')
    }
    const settings = getSettings?.()
    args = {
      ...args,
      codexProviderId,
      ...(args.env ? { env: codexProviderPlanEnv(args.env, settings) } : {}),
      launchConfig: {
        agentArgs: '',
        ...args.launchConfig,
        agentEnv: codexProviderPlanEnv(args.launchConfig?.agentEnv ?? {}, settings),
        codexProviderId
      }
    }
  }
  // A fresh provider process needs the host list even when no plugin runs on this launch.
  const pluginMcp =
    codexProviderId && launchAgent ? new IsolatedPluginMcp(launchAgent, args.worktreeId) : undefined
  if (
    !launchAgent ||
    !command ||
    isRestoreSpawnIntent(args.spawnIntent) ||
    args.resumeOrigin !== undefined ||
    args.resumeProviderSession !== undefined ||
    !pluginHookWanted('agent.launch.before')
  ) {
    return { args, pluginMcp }
  }
  // A teammate's own workspace is the kind of the Home it runs in; the hook runner names it so.
  const kind = args.worktreeId
    ? workspaceKindForWorktreeId(physicalWorkspaceOf(args.worktreeId))
    : null
  const schema = PLUGIN_HOOK_SPECS['agent.launch.before'].payload
  let override = false
  const decided = await runPluginHook(
    'agent.launch.before',
    schema,
    {
      agent: launchAgent,
      workspaceId: kind && kind !== 'floating' ? (args.worktreeId ?? null) : null,
      workspaceKind: kind === 'folder' ? 'folder' : kind === 'git-worktree' ? 'worktree' : null,
      ...(args.preAllocatedHandle ? { terminalId: args.preAllocatedHandle } : {}),
      command,
      env: {}
    },
    pluginMcp
      ? (plugin, payload, isCurrent) => {
          const change = schema.parse(payload)
          if (change.command !== command || !pluginMcp.capture(plugin, change.env, isCurrent)) {
            override = true
          }
        }
      : undefined
  )
  if (
    codexProviderId &&
    (override || decided.command !== command || Object.keys(decided.env).length)
  ) {
    throw new CodexProviderTerminalError('pluginOverride')
  }
  if (decided.command !== command) {
    // The caller checked its own command; a plugin's must not resume a chat-owned session either.
    const isKnownWsl =
      process.platform === 'win32' &&
      (Boolean(args.worktreeId && getWslContextFromWorktreeId(args.worktreeId)) ||
        isWslShellName(args.shellOverride) ||
        Boolean(args.cwd && isWslUncPath(args.cwd)))
    const fallbackCwd = args.worktreeId
      ? splitWorktreeIdForFilesystem(physicalWorkspaceOf(args.worktreeId))?.worktreePath
      : undefined
    const scope = args.connectionId
      ? { remote: true }
      : isKnownWsl || !args.cwd || isWslUncPath(args.cwd)
        ? { codexProviderId }
        : {
            codexProviderId,
            cwd: args.cwd,
            missingCwdFallback: fallbackCwd && !isWslUncPath(fallbackCwd) ? fallbackCwd : null,
            ...(process.platform !== 'win32' ? { wslDistro: null } : {})
          }
    await assertLegacyAiVaultResumeCommandAllowed(
      decided.command,
      () => runtime?.parts.chatHost.ensureStructuredAgentSessionHost() ?? Promise.resolve(),
      scope
    )
  }
  const addedKeys = Object.keys(decided.env)
  const env = addedKeys.length > 0 ? { ...args.env, ...decided.env } : undefined
  if (env && process.platform === 'win32') {
    // wsl.exe imports only the variables WSLENV names.
    addWslEnvKeys(env, addedKeys)
  }
  return { args: { ...args, command: decided.command, ...(env ? { env } : {}) }, pluginMcp }
}
