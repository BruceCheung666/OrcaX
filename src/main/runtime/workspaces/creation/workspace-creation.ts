import { resolveManagedWorkspacePlan } from '../task-folder/workspace-plan'
import {
  withLineageProvenance,
  type WorktreeLineageInput,
  type WorktreeLineageResolution
} from '../lineage/runtime-worktree-lineage-resolution'
import { RuntimeLineageError, LINEAGE_PARENT_AMBIGUOUS } from '../lineage/runtime-lineage-error'
import type { Repo } from '../../../../shared/repository/repo-types'
import { RuntimeResourceWorkspaceCreation } from './runtime-resource-workspace-creation'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import type { CreateWorktreeResult } from '../../../../shared/worktree/create-types'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { ExecutionHostNotDispatchableError } from '../../../providers/execution-host-provider-dispatch'
import { SshHostNotServedError } from '../../../providers/ssh-host-not-served-error'
import type { PreparationRearmHolder } from '../../../workspaces/creation/preparation/worktree-create-preparation'
import { invalidateAuthorizedRootsCacheForRepo } from '../../../ipc/worktrees/removal/registered-worktree-roots-scoped-invalidation'
import type { RuntimeWorkspaceCreateEvents } from '../../../workspaces/creation/workspace-create-telemetry'
import { assertWslMoveRepoWritable } from '../../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import type { WorkspaceCreationHandle } from '../lifecycle/workspace-lifecycle-creations'
import { workspaceLifecycleKey } from '../lifecycle/workspace-lifecycle-commands'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { withProjectWorktreeCreate } from '../../../workspaces/creation/worktree-create-in-flight'
import { extendOrcaWorktreeSettle } from '../../../ipc/worktrees/listing/orca-worktree-mutation-echo'
import { createdWorktreeLifecycleIdentity } from '../lifecycle/worktree-lifecycle-event'

export abstract class OrcaRuntimeWithCreateManagedWorktree extends RuntimeResourceWorkspaceCreation {
  abstract resolveLineageForWorktreeCreate(
    input?: WorktreeLineageInput,
    childRepo?: Repo
  ): Promise<WorktreeLineageResolution>

  async createManagedWorktree(
    args: RuntimeManagedWorktreeCreateArgs
  ): Promise<CreateWorktreeResult> {
    // Re-arm a consumed checkout after terminal startup, including failed creates.
    const rearm: PreparationRearmHolder = { fire: () => {} }
    try {
      const { trackRuntimeWorkspaceCreate } =
        await import('../../../workspaces/creation/workspace-create-telemetry')
      return await trackRuntimeWorkspaceCreate(args, (events) =>
        this.performManagedWorktreeCreate(args, rearm, events)
      )
    } finally {
      rearm.fire()
    }
  }

  private async performManagedWorktreeCreate(
    args: RuntimeManagedWorktreeCreateArgs,
    rearm: PreparationRearmHolder,
    events: RuntimeWorkspaceCreateEvents
  ): Promise<CreateWorktreeResult> {
    this.requireStore()

    const { assertOpenCodeModelLaunchPreferencesAbsent } =
      await import('../../../opencode/model-launch/opencode-model-startup-plan')
    assertOpenCodeModelLaunchPreferencesAbsent(
      args.startup ? (args.startupAgent ?? args.createdWithAgent) : undefined,
      args.startupSessionOptions ?? args.startupLaunchPreferences
    )

    const repo = await this.resolveRepoSelector(args.repoSelector)
    return withProjectWorktreeCreate(repo, async () => {
      const { applyWorkspaceCreatePluginHook } =
        await import('../../../plugins/hooks/workspace-create-plugin-hook')
      const request = await applyWorkspaceCreatePluginHook(args, repo)
      // Listed from here: a create refused before its project resolved has nothing to show.
      const creation = this.workspaceLifecycle?.openCreate({
        creationId: request.creationId,
        repoId: repo.id,
        keyOf: (worktreeId) => workspaceLifecycleKey(getRepoExecutionHostId(repo), worktreeId)
      })
      return this.createInResolvedProject(request, repo, creation, rearm, events).finally(() =>
        creation?.close()
      )
    })
  }

  private async createInResolvedProject(
    args: RuntimeManagedWorktreeCreateArgs,
    repo: Repo,
    creation: WorkspaceCreationHandle | undefined,
    rearm: PreparationRearmHolder,
    events: RuntimeWorkspaceCreateEvents
  ): Promise<CreateWorktreeResult> {
    const store = this.requireStore()
    const onWorkspaceCreated = (worktreeId: string): void => {
      creation?.named(worktreeId)
      args.onWorkspaceCreated?.(worktreeId)
    }
    assertWslMoveRepoWritable(store, repo)
    const createSettings = store.getSettings()
    const [
      { resolveManagedWorktreeCreateStartup },
      { createdWorkspaceActivationCallbacks },
      { resolveWorktreeCreateRoute }
    ] = await Promise.all([
      import('../startup/managed-worktree-create-startup'),
      import('../startup/workspace-create-activation'),
      import('../../../workspaces/creation/worktree-create-execution-host-route')
    ])
    const startup = await resolveManagedWorktreeCreateStartup(
      args,
      createSettings.disabledTuiAgents,
      {
        agent: (...inputs) => this.buildStartupForAgent(repo, ...inputs),
        draft: (...inputs) => this.buildStartupForDraft(repo, ...inputs)
      }
    )
    const activationCallbacks = createdWorkspaceActivationCallbacks(
      this.notifyActivateWorktree.bind(this),
      args.navigation,
      {
        hostId: getRepoExecutionHostId(repo),
        ...(args.creatorWindowKey ? { creatorWindowKey: args.creatorWindowKey } : {})
      }
    )
    const lineageInput =
      args.lineage || args.comment ? { ...args.lineage, comment: args.comment } : undefined
    // Match IPC routing: executionHostId-only SSH repos must not create locally.
    const createRoute = resolveWorktreeCreateRoute(repo)
    const plan = resolveManagedWorkspacePlan(store, repo, args)
    const lineageResolution = await this.resolveLineageForWorktreeCreate(lineageInput, repo).catch(
      async (error: unknown) => {
        if (!plan && isFolderRepo(repo)) {
          return undefined
        }
        if (error instanceof RuntimeLineageError && error.code === LINEAGE_PARENT_AMBIGUOUS) {
          const { formatAmbiguousCwdParentMessage } =
            await import('../lineage/runtime-worktree-lineage-resolution')
          throw new RuntimeLineageError(
            error.code,
            formatAmbiguousCwdParentMessage(args.startupAgent ?? args.createdWithAgent)
          )
        }
        throw error
      }
    )
    const stampedArgs = withLineageProvenance(args, lineageResolution)
    if (isFolderRepo(repo) || plan) {
      return this.createResourceWorkspace({
        args: stampedArgs,
        repo,
        plan,
        startup,
        activationCallbacks,
        events,
        onWorkspaceCreated,
        lineageResolution
      })
    }
    if (!lineageResolution) {
      throw new Error('Missing workspace lineage resolution')
    }
    if (createRoute.kind === 'runtime') {
      throw new ExecutionHostNotDispatchableError(createRoute.hostId)
    }
    const timing = events.begin(repo.path)
    if (createRoute.kind === 'ssh') {
      // Tagged before the refusal so the failed-create event keeps naming its host.
      timing.recordExecutionHost('ssh')
      throw new SshHostNotServedError(createRoute.connectionId)
    }
    const [
      { createRuntimeLocalManagedWorktree },
      { buildRuntimeSetupReceipt, prepareRuntimeLocalWorktreeSetup },
      { notifyLineageRepos },
      { startRuntimeLocalWorktreeTerminals }
    ] = await Promise.all([
      import('./runtime-local-worktree-create'),
      import('./runtime-local-worktree-setup'),
      import('../../../workspaces/catalog/worktree-lineage-change-notification'),
      import('../startup/runtime-local-worktree-terminal-startup')
    ])
    const localCreate = await createRuntimeLocalManagedWorktree({
      request: stampedArgs,
      repo,
      store: this.requireStore(),
      createdWithAgent: startup.effectiveCreatedWithAgent,
      hostedReviewExecutionContext: this.getHostedReviewExecutionOptions(repo),
      resolveRemoteTrackingBase: (path, base, ...options) =>
        this.resolveRemoteTrackingBase(path, base, ...options),
      hasRemoteTrackingRef: (path, base, ...options) =>
        this.hasRemoteTrackingRef(path, base, ...options),
      refreshRemoteTrackingBase: (path, base, ...options) =>
        this.getOrStartRemoteTrackingBaseRefresh(path, base, ...options),
      fetchRemote: (path, remote, ...options) =>
        this.fetchRemoteWithCache(path, remote, ...options),
      onWorktreeMetadataPersisted: (persistedWorktree) => {
        onWorkspaceCreated(persistedWorktree.id)
        return this.recordCreatedWorktreeLineage(persistedWorktree, lineageResolution)
      },
      rearm,
      timing
    })
    const { worktree, worktreePath, includeCopyWarning, created, addResult, metadataResult } =
      localCreate
    const { lineage, workspaceLineage } = metadataResult
    const repoHostId = getRepoExecutionHostId(repo)
    // Register the fresh row (and any new instanceId) with window ownership before terminals bind or activate.
    await this.noteWorkspaceCreated(
      worktree.hostId === repoHostId ? worktree : { ...worktree, hostId: repoHostId }
    )

    const preparedSetup = await prepareRuntimeLocalWorktreeSetup({
      request: args,
      repo,
      worktreePath,
      settings: createSettings,
      runtimeTarget: this.getLocalGitExecutionOptionArgs(repo)[0],
      shouldUseSetupRunner: this.canUseSetupRunner(startup.effectiveStartup),
      warning:
        [localCreate.staleBaseWarning, includeCopyWarning, addResult.upstreamWarning]
          .filter(Boolean)
          .join(' ') || undefined
    })
    const { setup, defaultTabs, setupTrustMismatch } = preparedSetup

    this.invalidateResolvedWorktreeCache()
    this.invalidateWorktreeScanCacheForRepo(repo.id)
    // Invalidate this repo's authorized-root cache so CLI creates work; global invalidation needlessly rescans every repo.
    invalidateAuthorizedRootsCacheForRepo(store, repo)

    extendOrcaWorktreeSettle(repo.id)
    notifyLineageRepos(this.notifyWorktreesChanged.bind(this), repo.id, lineage?.parentWorktreeId)
    const terminalResult = await startRuntimeLocalWorktreeTerminals({
      request: args,
      repo,
      worktree,
      setup,
      defaultTabs,
      startup: startup.effectiveStartup,
      startupFollowup: startup.effectiveStartupFollowup,
      startupLaunchRuntime: startup.startupLaunchRuntime,
      createdWithAgent: startup.effectiveCreatedWithAgent,
      promisedAgentChat: args.promisedAgentChat,
      draftPaste: startup.effectiveDraftPaste,
      warning: preparedSetup.warning,
      ports: this.localWorktreeTerminalPorts(args, activationCallbacks.local, worktree)
    })
    this.emitWorktreeLifecycle({
      kind: 'created',
      worktreeId: worktree.id,
      path: worktree.path,
      branch: worktree.branch,
      ...createdWorktreeLifecycleIdentity(worktree)
    })
    return {
      worktree: {
        ...worktree,
        parentWorktreeId: lineage?.parentWorktreeId ?? null,
        childWorktreeIds: [],
        lineage,
        workspaceLineage,
        git: created
      },
      ...(lineageInput ? metadataResult : {}),
      ...(terminalResult.returnedSetup ? { setup: terminalResult.returnedSetup } : {}),
      ...(args.awaitTerminalProvisioning
        ? {
            setupReceipt: buildRuntimeSetupReceipt(
              preparedSetup,
              terminalResult.didSpawnSetup,
              terminalResult.setupTerminalHandle
            )
          }
        : {}),
      ...(defaultTabs ? { defaultTabs } : {}),
      ...(setupTrustMismatch ? { setupTrustMismatch } : {}),
      ...(terminalResult.warning ? { warning: terminalResult.warning } : {}),
      ...(localCreate.baseFallback ? { baseFallback: localCreate.baseFallback } : {}),
      ...(addResult.localBaseRefRefresh
        ? { localBaseRefRefresh: addResult.localBaseRefRefresh }
        : {}),
      ...(addResult.localBaseRefUpdateSuggestion
        ? { localBaseRefUpdateSuggestion: addResult.localBaseRefUpdateSuggestion }
        : {}),
      ...(terminalResult.setupBlocked
        ? { startupTerminal: { spawned: false } }
        : terminalResult.didSpawnStartup && terminalResult.startupTerminalHandle
          ? {
              startupTerminal: {
                spawned: true,
                handle: terminalResult.startupTerminalHandle,
                ...(terminalResult.startupTerminalTabId
                  ? { tabId: terminalResult.startupTerminalTabId }
                  : {}),
                ...(terminalResult.startupTerminalPaneKey
                  ? { paneKey: terminalResult.startupTerminalPaneKey }
                  : {}),
                ...(terminalResult.startupTerminalPtyId
                  ? { ptyId: terminalResult.startupTerminalPtyId }
                  : {}),
                surface: 'background' as const
              }
            }
          : {})
    }
  }
}
