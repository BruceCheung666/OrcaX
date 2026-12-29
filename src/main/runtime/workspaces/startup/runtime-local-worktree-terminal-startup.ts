import {
  CODEX_SETUP_FAILED,
  needsCodexSetup,
  runCodexWorkspaceSetup
} from './codex-workspace-setup'
import {
  provisionArgs,
  callerProvidesInitialSurface,
  setupPlatform
} from './worktree-initial-terminals'
import { randomUUID } from 'node:crypto'
import { formatTerminalStartFailure } from '../../../../shared/terminal/pty/lifecycle/terminal-start-failure'
import { readableWslDistroHoldText } from '../../../../shared/remote-runtime/wsl-hosts/wsl-distro-stopped-hold'
import { paneIdentity } from '../../terminal/identity/runtime-terminal-pane-identity'
import { shouldSeedWorktreePrimaryTerminal } from '../../../../shared/worktree/creation/worktree-first-surface'
import type { CreateWorktreeResult } from '../../../../shared/worktree/create-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { Worktree } from '../../../../shared/worktree/types'
import type { WorktreeStartupLaunch } from '../../../../shared/worktree/creation/launch-types'
import type { AgentLaunchRuntime } from '../../../../shared/agent-launch/startup/agent-launch-runtime'
import { createSequencedSetupAgentCommands } from '../../../../shared/agent-launch/startup/setup-agent-sequencing'
import type { RuntimeTerminalCreate } from '../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import { errorMessage } from '../../../../shared/errors/error-message'
import type { TerminalCreateOptions } from '../../terminal/launch/terminal-create-options'
import { ownerSurfacing } from '../../terminal/launch/terminal-presentation'
import type { RuntimeManagedWorktreeCreateArgs } from '../creation/runtime-managed-worktree-create-types'
import type {
  WorktreeStartupDraftPaste,
  WorktreeStartupFollowup
} from './runtime-worktree-agent-startup'
import type { WorktreeTerminalProvisioningArgs } from './runtime-worktree-terminal-provisioning'

export type RuntimeLocalWorktreeTerminalPorts = {
  canSpawn: boolean
  waitForSetup?: (handle: string, timeout: AbortSignal) => Promise<{ exitCode: number | null }>
  provisionInBackground?: () => boolean
  createTerminal: (
    selector: string,
    options: TerminalCreateOptions
  ) => Promise<RuntimeTerminalCreate>
  pasteDraft: (handle: string, draft: WorktreeStartupDraftPaste) => void
  sendFollowup: (
    handle: string,
    followup: WorktreeStartupFollowup,
    terminal: RuntimeTerminalCreate
  ) => void
  provision: (
    options: WorktreeTerminalProvisioningArgs
  ) => Promise<{ setupSpawned: boolean; setupTerminalHandle: string | null }>
  activate: (
    repoId: string,
    worktreeId: string,
    startup?: WorktreeStartupLaunch,
    // Only work main tried to start and failed; the host window retries it where the user sees it.
    failedSetup?: CreateWorktreeResult['setup'],
    failedDefaultTabs?: CreateWorktreeResult['defaultTabs'],
    providesInitialSurface?: boolean
  ) => void
}

export type RuntimeLocalWorktreeTerminalStartupResult = {
  warning?: string
  returnedSetup?: CreateWorktreeResult['setup']
  didSpawnSetup: boolean
  didSpawnStartup: boolean
  setupBlocked?: true
  setupTerminalHandle: string | null
  startupTerminalHandle: string | null
  startupTerminalTabId: string | null
  startupTerminalPaneKey: string | null
  startupTerminalPtyId: string | null
}

export async function startRuntimeLocalWorktreeTerminals(args: {
  request: Omit<RuntimeManagedWorktreeCreateArgs, 'repoSelector' | 'name'>
  repo: Pick<Repo, 'id'>
  worktree: Worktree
  setup?: CreateWorktreeResult['setup']
  defaultTabs?: CreateWorktreeResult['defaultTabs']
  startup?: WorktreeStartupLaunch
  startupFollowup?: WorktreeStartupFollowup
  /** What a host-built startup was quoted for, or the repair error it fails with. */
  startupLaunchRuntime?: AgentLaunchRuntime | Error
  createdWithAgent?: TuiAgent
  promisedAgentChat?: boolean
  draftPaste?: WorktreeStartupDraftPaste
  warning?: string
  ports: RuntimeLocalWorktreeTerminalPorts
}): Promise<RuntimeLocalWorktreeTerminalStartupResult> {
  const { request, repo, worktree, startup, ports } = args
  const defaultTabs = args.setup && request.setupOnly ? undefined : args.defaultTabs
  let { setup } = args
  const shouldActivate = request.activate === true || request.runHooks === true
  let warning = args.warning
  let didSpawnStartup = false
  let didSpawnSetup = false
  let setupTerminalHandle: string | null = null
  let startupTerminalHandle: string | null = null
  let startupTerminalTabId: string | null = null
  let startupTerminalPaneKey: string | null = null
  let startupTerminalPtyId: string | null = null
  let sequencedStartup = startup
  let wrappedSetup: WorktreeTerminalProvisioningArgs['wrappedSetup']
  const codexProviderId = startup?.codexProviderId ?? startup?.launchConfig?.codexProviderId
  const launchAgent = args.createdWithAgent ?? startup?.launchAgent
  const directAfterSetup =
    needsCodexSetup(launchAgent, setup) &&
    (startup !== undefined || request.observeSetupCompletion !== true)
  let setupBlocked = false
  if (startup && setup?.waitForAgentStartup === true && !directAfterSetup) {
    const platform = setupPlatform(setup, process.platform === 'win32' ? 'windows' : 'posix')
    const completionToken = request.observeSetupCompletion ? randomUUID() : undefined
    const sequenced = createSequencedSetupAgentCommands({
      runnerScriptPath: setup.runnerScriptPath,
      startupCommand: startup.command,
      launchAgent: args.createdWithAgent,
      platform,
      shell: setup.shell,
      ...(completionToken ? { completionToken } : {})
    })
    sequencedStartup = {
      ...startup,
      command: sequenced.startupCommand,
      ...(sequenced.startupEnv ? { env: { ...startup.env, ...sequenced.startupEnv } } : {})
    }
    wrappedSetup = {
      command: sequenced.setupCommand,
      ...(completionToken ? { completionToken } : {})
    }
    setup = { ...setup, envVars: { ...setup.envVars, ...sequenced.setupEnv } }
  }

  if (directAfterSetup && setup) {
    const result = await runCodexWorkspaceSetup(worktree, setup, ports, shouldActivate)
    didSpawnSetup = result.setupSpawned
    setupTerminalHandle = result.setupTerminalHandle
    setupBlocked = !result.succeeded
    if (setupBlocked) {
      warning = appendFailure(warning, worktree.path, 'startup', new Error(CODEX_SETUP_FAILED))
    }
  }
  if (sequencedStartup && !setupBlocked) {
    try {
      const launchRuntime = args.startupLaunchRuntime
      const terminal = await ports.createTerminal(`id:${worktree.id}`, {
        command: sequencedStartup.command,
        ...(codexProviderId ? { codexProviderId } : {}),
        ...(request.startupCwd ? { cwd: request.startupCwd } : {}),
        ...paneIdentity(request.startupPaneKey),
        ...(request.startupTitle ? { title: request.startupTitle } : {}),
        ...(setup && startup ? { claudeAgentTeamsSourceCommand: startup.command } : {}),
        env: sequencedStartup.env,
        ...(sequencedStartup.launchConfig ? { launchConfig: sequencedStartup.launchConfig } : {}),
        ...(sequencedStartup.sessionOptions
          ? { appliedSessionOptions: sequencedStartup.sessionOptions }
          : {}),
        ...(launchAgent ? { launchAgent } : {}),
        ...(launchRuntime instanceof Error
          ? { startFailure: launchRuntime }
          : launchRuntime
            ? { launchRuntime }
            : {}),
        ...(sequencedStartup.viewMode ? { viewMode: sequencedStartup.viewMode } : {}),
        startupCommandDelivery: sequencedStartup.startupCommandDelivery,
        telemetry: sequencedStartup.telemetry,
        // Keep failed starts visible in their panes.
        keepPaneOnStartFailure: true as const,
        ...ownerSurfacing(shouldActivate)
      })
      request.onStartupTerminalCreated?.(terminal)
      if (args.draftPaste) {
        ports.pasteDraft(terminal.handle, args.draftPaste)
      }
      if (args.startupFollowup) {
        ports.sendFollowup(terminal.handle, args.startupFollowup, terminal)
      }
      didSpawnStartup = true
      startupTerminalHandle = terminal.handle
      startupTerminalTabId = terminal.tabId ?? null
      startupTerminalPaneKey = terminal.paneKey ?? null
      startupTerminalPtyId = terminal.ptyId ?? null
    } catch (error) {
      warning = appendFailure(warning, worktree.path, 'startup', error)
    }
  }

  // Failed agents retain their pane; do not seed an extra shell.
  const startupPaneHeld = didSpawnStartup || Boolean(sequencedStartup)
  if (shouldActivate) {
    // The host's activation window may be a different viewer from the caller of a plain create.
    const provisionInBackground =
      ports.provisionInBackground?.() === true ||
      (!sequencedStartup &&
        !setup &&
        !defaultTabs &&
        request.terminalImageViewerSupported !== undefined)
    // Main provisions even without an open window; no window takes over.
    const runtimeWillProvision =
      ports.canSpawn &&
      (request.awaitTerminalProvisioning === true ||
        provisionInBackground ||
        Boolean(setup || defaultTabs))
    if (runtimeWillProvision && (!directAfterSetup || defaultTabs)) {
      const provisioned = await ports.provision({
        ...provisionArgs(
          { ...args, defaultTabs, setup: directAfterSetup ? undefined : setup },
          startupTerminalHandle,
          startupPaneHeld,
          wrappedSetup
        ),
        ...ownerSurfacing(!provisionInBackground)
      })
      didSpawnSetup ||= provisioned.setupSpawned
      setupTerminalHandle ??= provisioned.setupTerminalHandle
    }
    ports.activate(
      repo.id,
      worktree.id,
      // Main retains failed startup presentation, not the window.
      undefined,
      undefined,
      undefined,
      ...(args.promisedAgentChat && !startup ? ([true] as const) : [])
    )
  } else if (
    ports.canSpawn &&
    (directAfterSetup ? defaultTabs : setup || defaultTabs || didSpawnStartup)
  ) {
    const provisioning = ports.provision({
      ...provisionArgs(
        { ...args, defaultTabs, setup: directAfterSetup ? undefined : setup },
        startupTerminalHandle,
        startupPaneHeld,
        wrappedSetup
      ),
      surfaceOwner: false
    })
    if (request.awaitTerminalProvisioning) {
      const provisioned = await provisioning
      didSpawnSetup ||= provisioned.setupSpawned
      setupTerminalHandle ??= provisioned.setupTerminalHandle
    } else {
      void provisioning
      if (setup && !directAfterSetup) {
        didSpawnSetup = true
      }
    }
  } else if (
    ports.canSpawn &&
    shouldSeedWorktreePrimaryTerminal({
      hasPrimarySurface: startupPaneHeld,
      callerProvidesSurface: callerProvidesInitialSurface(args)
    })
  ) {
    try {
      await ports.createTerminal(`id:${worktree.id}`, { surfaceOwner: false })
    } catch (error) {
      warning = appendFailure(warning, worktree.path, 'initial', error)
    }
  }
  const returnedSetup =
    didSpawnSetup || directAfterSetup
      ? undefined
      : setup
        ? {
            ...setup,
            ...(didSpawnStartup && wrappedSetup ? { command: wrappedSetup.command } : {})
          }
        : undefined
  return {
    ...(warning ? { warning } : {}),
    ...(returnedSetup ? { returnedSetup } : {}),
    didSpawnSetup,
    ...(setupBlocked ? { setupBlocked: true as const } : {}),
    didSpawnStartup,
    setupTerminalHandle,
    startupTerminalHandle,
    startupTerminalTabId,
    startupTerminalPaneKey,
    startupTerminalPtyId
  }
}

function appendFailure(
  warning: string | undefined,
  path: string,
  kind: 'startup' | 'initial',
  error: unknown
): string {
  const message = readableWslDistroHoldText(
    formatTerminalStartFailure(error) ?? errorMessage(error)
  )
  const failure = `failed to create the ${kind} terminal for ${path}: ${message}`
  const combined = warning
    ? `${warning} Also ${failure}`
    : `${failure[0].toUpperCase()}${failure.slice(1)}`
  console.warn(`[worktree-create] ${combined}`)
  return combined
}
