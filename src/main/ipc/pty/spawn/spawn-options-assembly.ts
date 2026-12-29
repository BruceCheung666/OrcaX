import { suppressDeniedDaemonExtensions } from '../../../agent-hooks/installation/agent-hook-host-settings'
import { withClaudeAgentViewPlugin } from '../../../../shared/agent-hook-listener/providers/claude/view/claude-agent-view-launch'
import { resolveStartupShell } from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import {
  resolveAvailableWindowsTerminalShell,
  resolveLocalWindowsAgentStartupShell
} from '../../../../shared/shell/launch/windows-terminal-shell'
import { resolveEffectiveWindowsTerminalShellAsync } from '../../../pty/shell-startup/git-bash'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { withCodexStartupImageCommand } from '../../../../shared/agent-launch/startup/codex-startup-image-command'
import { prepareOpenCodePtyLaunch } from '../../../opencode/opencode-pty-launch'
import { planCodexNoDaemonLaunch } from '../../../pty/shell-startup/codex-no-daemon-launch-command'
import { applyAgentWorkspaceTrustToSpawn } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import type { PtySpawnOptions } from '../../../providers/pty/provider-contract'
import { getWslContextFromWorktreeId } from '../../../providers/local-pty/local-pty-launch-context'
import { getStartupTerminalIngressIntent } from '../../../pty/host-env/terminal-startup-color-query-replies'
import { promoteAgentTeamsShimPath } from '../../../pty/host-env/path'
import { resolveConfiguredTerminalShellArgs } from '../../../pty/host-env/configured-terminal-shell-args'
import { applyTerminalImageEnvironment } from './terminal-image-environment'
import type { TerminalMcpPaneLaunch } from '../../../mcp-servers/terminal/terminal-mcp-launch'
import { withSpawnTerminalMcpServers } from '../../../mcp-servers/terminal/terminal-mcp-spawn-step'
import { applyFullAccessRuleToSpawn } from './spawn-full-access-rule'
import { planClaudeRootLaunch } from '../../../../shared/agent-launch/permissions/claude-root-bypass-launch'
import { injectTerminalProjectEnv, resolveTerminalProjectEnv } from './terminal-project-env'
import { keepClaudePluginUpdates } from './claude-plugin-update-env'
import { withClaudeForkResumeFallback } from './claude-fork-resume-fallback'
import { withClaudeNeverPromptedFreshStart } from './claude-never-prompted-resume'
import { withClaudeOwnFolderResume } from './claude-own-folder-resume'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import { bindCodexProviderProcess } from './codex-provider-process'

import type { PtySpawnLaunchOptionsInput } from './spawn-launch-options-input'
export type { PtySpawnLaunchOptionsInput } from './spawn-launch-options-input'

export async function assemblePtySpawnLaunchOptions(input: PtySpawnLaunchOptionsInput): Promise<{
  spawnOptions: PtySpawnOptions
  env: Record<string, string> | undefined
  launchCommand: string | undefined
  /** What the host's MCP server list gave the pane; null when it was left as main leaves it. */
  terminalMcp: TerminalMcpPaneLaunch | null
  /** Run again right before the provider starts it: a team rule can arrive while it waits. */
  applyTeamRules: (spawnOptions: PtySpawnOptions) => void
  /** A never-prompted Claude restore starts fresh, so commit must not publish the saved session. */
  resumeArgvDropped: boolean
}> {
  const { args } = input
  const connectionId = args.connectionId ?? undefined
  const launchAgent = isTuiAgent(args.launchAgent) ? args.launchAgent : undefined
  const providerLaunch = launchAgent === 'codex-third-party'
  const isLocalHostShell = !connectionId && input.codexRuntime !== 'wsl'
  const shouldResolveLocalGitBash = isLocalHostShell && input.expectedWslDistro === null
  const resolveLocalShell = (shell: string | undefined) =>
    process.platform === 'win32' && input.gitBashAvailable !== undefined
      ? (resolveAvailableWindowsTerminalShell(shell, input.gitBashAvailable) ?? shell)
      : resolveEffectiveWindowsTerminalShellAsync(shell)
  const effectiveShellOverride =
    shouldResolveLocalGitBash && input.shellOverride !== undefined
      ? await resolveLocalShell(input.shellOverride)
      : input.shellOverride
  const effectiveWindowsShell = shouldResolveLocalGitBash
    ? (effectiveShellOverride ??
      (await resolveLocalShell(input.getSettings?.()?.terminalWindowsShell)))
    : (input.shellOverride ?? input.getSettings?.()?.terminalWindowsShell)
  const shell = resolveStartupShell(
    input.codexRuntime === 'wsl' ? 'linux' : process.platform,
    resolveLocalWindowsAgentStartupShell({
      platform: process.platform,
      isRemote: !isLocalHostShell,
      terminalWindowsShell: effectiveWindowsShell
    })
  )
  const openCodeLaunch = await prepareOpenCodePtyLaunch({
    command: input.launchCommand,
    agent: launchAgent,
    env: input.env,
    envToDelete: input.envToDelete,
    cwd: input.cwd,
    connectionId,
    isFreshLaunch: !input.preAdoptedStablePane && input.launchCommand !== undefined,
    shell,
    ...(input.codexRuntime === 'wsl'
      ? { wsl: { distro: input.expectedWslDistro ?? undefined } }
      : {})
  })
  const settings = input.getSettings?.()
  const env = { ...openCodeLaunch.env }
  if (input.isDaemonHostSpawn && isLocalHostShell && input.expectedWslDistro === null) {
    suppressDeniedDaemonExtensions(env, input.envToDelete, settings)
  }
  const inlineImagesEnabled = applyTerminalImageEnvironment(
    env,
    input.envToDelete,
    launchAgent,
    settings?.terminalInlineImages,
    input.headlessHost
  )
  const neverPrompted = await withClaudeNeverPromptedFreshStart(
    input,
    await withClaudeForkResumeFallback(input, openCodeLaunch.command, launchAgent, shell),
    launchAgent,
    shell
  )
  const resumeCommand = neverPrompted.command
  const projectEnv = connectionId
    ? {}
    : await resolveTerminalProjectEnv(input.store, args.worktreeId)
  const mcp = await withSpawnTerminalMcpServers(input, {
    launchAgent,
    command: await withClaudeOwnFolderResume(input, resumeCommand, launchAgent, shell, {
      ...process.env,
      ...projectEnv,
      ...env
    }),
    env,
    shell,
    connectionId
  })
  const pluginDir = !connectionId ? env.ORCA_CLAUDE_AGENT_VIEW_PLUGIN_DIR : undefined
  const viewedCommand =
    pluginDir && mcp.command
      ? withClaudeAgentViewPlugin(mcp.command, pluginDir, shell)
      : mcp.command
  // Claude exits as root on its bypass switch; only a shell on this host shares main's uid.
  const rootLaunch = planClaudeRootLaunch({
    command: viewedCommand,
    agent: launchAgent,
    shell,
    isRoot: !connectionId && input.codexRuntime !== 'wsl' && process.getuid?.() === 0,
    env: [env, process.env]
  })
  const launchCommand = rootLaunch?.command ?? viewedCommand
  promoteAgentTeamsShimPath(env, input.requestedAgentTeamsPath)
  const startupIngress = getStartupTerminalIngressIntent(args)
  const spawnOptions: PtySpawnOptions = {
    cols: args.cols,
    rows: args.rows,
    ...(!connectionId && process.platform !== 'win32' && args.cell ? { cell: args.cell } : {}),
    cwd: input.cwd,
    ...(input.prevalidatedCwd && !input.isDaemonHostSpawn
      ? { prevalidatedCwd: input.prevalidatedCwd }
      : {}),
    env,
    // The floating terminal belongs to no workspace, so it keeps the shell's own history (#15942).
    historyIsolationEnabled:
      args.worktreeId !== FLOATING_TERMINAL_WORKTREE_ID &&
      (input.historyIsolationEnabled ?? settings?.terminalScopeHistoryByWorktree ?? true),
    ...(launchAgent ? { launchAgent } : {}),
    ...(input.spawnIntent ? { spawnIntent: input.spawnIntent } : {}),
    ...(input.isNewSession ? { isNewSession: true } : {}),
    ...(rootLaunch ? { startupNotice: rootLaunch.notice } : {}),
    ...(args.commandDelivery !== undefined ? { commandDelivery: args.commandDelivery } : {}),
    ...(args.worktreeId !== undefined ? { worktreeId: args.worktreeId } : {}),
    ...(startupIngress ? { startupIngress } : {}),
    envToDelete: input.envToDelete
  }
  if (!connectionId && !input.isDaemonHostSpawn) {
    spawnOptions.codexHomePathOverride = { value: input.selectedCodexHomePath }
  }
  const noDaemonLaunch = providerLaunch
    ? null
    : planCodexNoDaemonLaunch({
        command: launchCommand,
        executesOnThisHost: !connectionId && input.codexRuntime !== 'wsl',
        shellOverride: effectiveShellOverride,
        env,
        envToDelete: input.envToDelete,
        cwd: input.cwd
      })
  const command = noDaemonLaunch ? await noDaemonLaunch : launchCommand
  if (command !== undefined) {
    spawnOptions.command =
      !providerLaunch &&
      !connectionId &&
      inlineImagesEnabled &&
      !input.envToDelete.includes('KITTY_WINDOW_ID')
        ? withCodexStartupImageCommand(command, shell)
        : command
  }
  if (args.startupCommandDelivery !== undefined) {
    spawnOptions.startupCommandDelivery = args.startupCommandDelivery
  }
  bindCodexProviderProcess(input, command, shell, spawnOptions)
  const trustWrite = providerLaunch
    ? null
    : applyAgentWorkspaceTrustToSpawn({
        launchAgent: args.launchAgent,
        worktreeId: args.worktreeId,
        trustWorktreeId: args.trustWorktreeId,
        cwd: input.cwd,
        store: input.store,
        isFreshLaunch: !input.preAdoptedStablePane && launchCommand !== undefined,
        settings: input.getSettings?.(),
        env,
        claudeAuth: input.claudeAuth,
        wslDistro: input.expectedWslDistro,
        connectionId: connectionId ?? null,
        codexHome: input.selectedCodexHomePath,
        spawnOptions
      })
  if (trustWrite) {
    await trustWrite
  }
  if (input.paneKey) {
    spawnOptions.paneKey = input.paneKey
  }
  if (typeof args.tabId === 'string' && args.tabId.length > 0 && args.tabId.length <= 512) {
    spawnOptions.tabId = args.tabId
  }
  if (input.sessionId !== undefined) {
    spawnOptions.sessionId = input.sessionId
  }
  if (!connectionId) {
    injectTerminalProjectEnv(projectEnv, spawnOptions, env)
    await keepClaudePluginUpdates(input, spawnOptions, projectEnv, shell)
    // Daemon spawns must honor saved Windows shell preference too.
    if (effectiveShellOverride !== undefined) {
      spawnOptions.shellOverride = effectiveShellOverride
    }
    spawnOptions.terminalShellArgs = resolveConfiguredTerminalShellArgs({
      connectionId,
      requestedShellOverride: args.shellOverride,
      launchCommand,
      settings: input.getSettings?.()
    })
    if (process.platform === 'win32') {
      // Preserve the PowerShell implementation choice across both provider paths.
      spawnOptions.terminalWindowsWslDistro = input.expectedWslDistro
      spawnOptions.terminalWindowsPowerShellImplementation = input.getSettings
        ? (input.getSettings()?.terminalWindowsPowerShellImplementation ?? 'auto')
        : undefined
      // Inherited ORIGINAL_PATH makes login Git Bash discard this launch's prepended PATH.
      if (
        shouldResolveLocalGitBash &&
        (input.isDaemonHostSpawn || !getWslContextFromWorktreeId(args.worktreeId)) &&
        spawnOptions.env?.ORIGINAL_PATH === undefined &&
        !input.envToDelete.includes('ORIGINAL_PATH')
      ) {
        input.envToDelete.push('ORIGINAL_PATH')
      }
    }
  }
  const applyTeamRules = (options: PtySpawnOptions): void =>
    applyFullAccessRuleToSpawn(input, options, shell)
  applyTeamRules(spawnOptions)
  if (spawnOptions.env !== env) {
    // Project variables gave the options their own copy; the launch keeps this one.
    applyTeamRules({ ...spawnOptions, env })
  }
  return {
    spawnOptions,
    env,
    launchCommand,
    terminalMcp: mcp.pane,
    applyTeamRules,
    resumeArgvDropped: neverPrompted.resumeArgvDropped
  }
}
