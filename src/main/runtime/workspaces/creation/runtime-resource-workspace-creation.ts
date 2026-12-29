import type { WorktreeLineageResolution } from '../lineage/runtime-worktree-lineage-resolution'
import type { Repo } from '#shared/repository/repo-types'
import type { CreateWorktreeResult } from '#shared/worktree/create-types'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import type { ManagedWorkspacePlan } from '../task-folder/workspace-plan'
import type { resolveManagedWorktreeCreateStartup } from '../startup/managed-worktree-create-startup'
import type { createdWorkspaceActivationCallbacks } from '../startup/workspace-create-activation'
import type { RuntimeWorkspaceCreateEvents } from '../../../workspaces/creation/workspace-create-telemetry'
import { invalidateAuthorizedRootsCacheForRepo } from '../../../workspaces/authorized-roots/registered-worktree-roots-scoped-invalidation'
import { extendOrcaWorktreeSettle } from '../../../workspaces/catalog/orca-worktree-mutation-echo'
import type { ManagedWorktreeCreationHost } from './managed-worktree-creation-host'
import type { CreatedWorktreeTerminals } from '../startup/created-worktree-terminals'

export async function createResourceWorkspace(
  host: ManagedWorktreeCreationHost,
  terminals: CreatedWorktreeTerminals,
  {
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
    plan: ManagedWorkspacePlan
    startup: Awaited<ReturnType<typeof resolveManagedWorktreeCreateStartup>>
    activationCallbacks: ReturnType<typeof createdWorkspaceActivationCallbacks>
    events: RuntimeWorkspaceCreateEvents
    onWorkspaceCreated: (id: string) => void
    lineageResolution?: WorktreeLineageResolution
  }
): Promise<CreateWorktreeResult> {
  const store = host.requireStore()
  let metadata:
    | Pick<CreateWorktreeResult, 'lineage' | 'workspaceLineage' | 'crossStoreLineage' | 'warnings'>
    | undefined
  events.begin(repo.path)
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
      terminals: terminals.portsFor(args, activationCallbacks.local),
      onPersisted: async (worktree) => {
        if (lineageResolution) {
          metadata = host.lineage.record(worktree, lineageResolution)
        }
        await host.noteWorkspaceCreated(worktree)
        host.changes.invalidateScan(repo.id)
        invalidateAuthorizedRootsCacheForRepo(store, repo)
        extendOrcaWorktreeSettle(repo.id)
      },
      invalidateResolvedWorktrees: () => host.changes.invalidateWorktrees(),
      notifyWorktreesChanged: (repoId) => host.changes.notifyWorktrees(repoId),
      emitCreated: (event) => host.changes.emitLifecycle(event),
      activate: activationCallbacks.folder,
      setup: {
        runtimeTarget: () => host.gitOptions.local(repo),
        gitBashProbe: startup.gitBashProbe,
        shouldUseSetupRunner: host.canShowSetupTerminal() || Boolean(startup.effectiveStartup)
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
    notifyLineageRepos(host.changes.notifyWorktrees, repo.id, parent)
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
