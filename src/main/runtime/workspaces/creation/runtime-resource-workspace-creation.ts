import type { WorktreeLineageResolution } from '../lineage/runtime-worktree-lineage-resolution'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import type { CreateWorktreeResult } from '../../../../shared/worktree/create-types'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import type { ManagedWorkspacePlan } from '../task-folder/workspace-plan'
import type { resolveManagedWorktreeCreateStartup } from '../startup/managed-worktree-create-startup'
import type { createdWorkspaceActivationCallbacks } from '../startup/workspace-create-activation'
import type { RuntimeWorkspaceCreateEvents } from '../../../workspaces/creation/workspace-create-telemetry'
import { invalidateAuthorizedRootsCacheForRepo } from '../../../ipc/worktrees/removal/registered-worktree-roots-scoped-invalidation'
import { extendOrcaWorktreeSettle } from '../../../ipc/worktrees/listing/orca-worktree-mutation-echo'
import { OrcaRuntimeWithGroupFolderSetup } from './runtime-group-folder-setup-host'

export abstract class RuntimeResourceWorkspaceCreation extends OrcaRuntimeWithGroupFolderSetup {
  /** Overridden by OrcaRuntimeWithWindowOwnership to place newly created/re-created worktrees before terminals bind. */
  protected async noteWorkspaceCreated(_worktree: Worktree): Promise<void> {}

  protected async createResourceWorkspace({
    args,
    repo,
    plan,
    startup,
    activationCallbacks,
    events,
    onWorkspaceCreated,
    lineageResolution
  }: {
    args: RuntimeManagedWorktreeCreateArgs
    repo: Repo
    plan?: ManagedWorkspacePlan
    startup: Awaited<ReturnType<typeof resolveManagedWorktreeCreateStartup>>
    activationCallbacks: ReturnType<typeof createdWorkspaceActivationCallbacks>
    events: RuntimeWorkspaceCreateEvents
    onWorkspaceCreated: (id: string) => void
    lineageResolution?: WorktreeLineageResolution
  }): Promise<CreateWorktreeResult> {
    const store = this.requireStore()
    let metadata:
      | Pick<
          CreateWorktreeResult,
          'lineage' | 'workspaceLineage' | 'crossStoreLineage' | 'warnings'
        >
      | undefined
    events.begin(repo.path, { isFolder: !plan })
    const result = await (
      await import('./runtime-folder-worktree-create')
    ).createRuntimeFolderWorktree({
      plan,
      request: args,
      repo,
      startup: startup.effectiveStartup,
      startupFollowup: startup.effectiveStartupFollowup,
      startupLaunchRuntime: startup.startupLaunchRuntime,
      createdWithAgent: startup.effectiveCreatedWithAgent,
      promisedAgentChat: args.promisedAgentChat,
      onWorkspaceCreated,
      draftPaste: startup.effectiveDraftPaste,
      deps: {
        store,
        terminals: this.localWorktreeTerminalPorts(args, activationCallbacks.local),
        onPersisted: plan
          ? async (worktree) => {
              if (lineageResolution) {
                metadata = this.recordCreatedWorktreeLineage(worktree, lineageResolution)
              }
              await this.noteWorkspaceCreated(worktree)
              this.invalidateWorktreeScanCacheForRepo(repo.id)
              invalidateAuthorizedRootsCacheForRepo(store, repo)
              extendOrcaWorktreeSettle(repo.id)
            }
          : undefined,
        invalidateResolvedWorktrees: () => this.invalidateResolvedWorktreeCache(),
        notifyWorktreesChanged: (repoId) => this.notifyWorktreesChanged(repoId),
        emitCreated: (event) => this.emitWorktreeLifecycle(event),
        activate: activationCallbacks.folder,
        setup: {
          runtimeTarget: () => this.getLocalGitExecutionOptionArgs(repo)[0],
          shouldUseSetupRunner: this.canUseSetupRunner(startup.effectiveStartup)
        }
      }
    })
    if (!metadata || (!args.lineage && !args.comment)) {
      return result
    }
    const parent = metadata.lineage?.parentWorktreeId
    if (parent) {
      const { notifyLineageRepos } =
        await import('../../../workspaces/catalog/worktree-lineage-change-notification')
      notifyLineageRepos(this.notifyWorktreesChanged.bind(this), repo.id, parent)
    }
    return {
      ...result,
      ...metadata,
      worktree: {
        ...result.worktree,
        parentWorktreeId: parent ?? null,
        lineage: metadata.lineage,
        workspaceLineage: metadata.workspaceLineage
      }
    }
  }
  // A window, an agent or a PTY host can show setup in a terminal; otherwise it runs in-process.
  protected canUseSetupRunner(startup: unknown): boolean {
    return (
      this.authoritativeWindowId !== null || Boolean(startup) || Boolean(this.ptyController?.spawn)
    )
  }
}
