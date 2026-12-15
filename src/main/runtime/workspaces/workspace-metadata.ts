import type { GitSetMemberReviewRequest } from '../../../shared/rpc-contract/source-control/git-task-folder-params'
import { setWorkspaceMemberReview } from './source-control/workspace-member-review'
import { invalidateAuthorizedRootsCacheForRepo } from '../../ipc/worktrees/removal/registered-worktree-roots-scoped-invalidation'
import type { WorkspaceMemberChange } from '../../../shared/workspace/workspace'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../shared/execution-host/execution-host'
import type {
  RemoteFetchResult,
  RemoteTrackingBase
} from '../repositories/runtime-remote-fetch-controller'
import type { WorktreeBaseStatusEvent } from '../../../shared/worktree/base-refs/base-ref-drift-types'
import type { WorktreeMeta } from '../../../shared/worktree/meta-types'
import type { GitPushTarget, WorkspaceBotOwner } from '../../../shared/worktree/types'
import {
  persistRuntimeManagedWorktreeSortOrder,
  updateRuntimeManagedWorktreeMetadata
} from './metadata/runtime-managed-worktree-metadata'
import { releaseBotHomeOwners } from './metadata/release-bot-home-owners'
import type { CrossStoreParentRef } from '../../../shared/worktree/lineage-types'
import { RuntimeWorktreeReviewBase } from './metadata/runtime-worktree-review-base'
import type { WorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import {
  folderWorkspaceKey,
  parseWorkspaceKey
} from '../../../shared/workspace/identity/workspace-scope'
import { getRepoIdFromWorktreeId } from '../../../shared/worktree/id'
import { WORKSPACE_RECORD_DOMAINS } from '../../persistence/profile-save-domains'
import { countUnreadWorkspaces } from './metadata/unread-workspace-count'
import { ownsHostReadMarks } from '../../bots/team-share/teammate-rules'
import type { RpcCallerScope } from '../rpc/callers/rpc-caller-scope'

function writesWorkspaceRecords(domains: readonly string[] | undefined): boolean {
  return domains === undefined || WORKSPACE_RECORD_DOMAINS.some((d) => domains.includes(d))
}

export abstract class RuntimeWorkspaceMetadata extends RuntimeWorktreeReviewBase {
  async setWorkspaceArchived(workspaceId: string, archived: boolean, writer?: RpcCallerScope) {
    const { withWorkspaceMutation } = await import('./task-folder/workspace-mutation')
    return withWorkspaceMutation(workspaceId, async () => {
      const selector = `workspace:${workspaceId}`
      const current = await this.showManagedWorktree(selector, LOCAL_EXECUTION_HOST_ID)
      if (current.workspaceId !== workspaceId || !current.workspace) {
        throw new Error('Workspace is not managed by this host.')
      }
      await this.updateManagedWorktreeMeta(selector, { isArchived: archived }, writer)
      const { workspace } = await this.showManagedWorktree(selector, LOCAL_EXECUTION_HOST_ID)
      if (!workspace || (workspace.status === 'archived') !== archived) {
        throw new Error('The workspace archive state changed. Refresh and try again.')
      }
      return { workspace }
    })
  }

  async setMemberReview(request: GitSetMemberReviewRequest) {
    const result = await setWorkspaceMemberReview(this.requireStore(), request, (id) =>
      this.showManagedWorktree(`id:${id}`, LOCAL_EXECUTION_HOST_ID)
    )
    this.invalidateResolvedWorktreeCache()
    this.notifyWorktreesChanged(getRepoIdFromWorktreeId(result.parentId), {
      invalidateGitScans: false
    })
    return result
  }

  async changeWorkspaceMember(change: WorkspaceMemberChange) {
    const store = this.requireStore()
    const row = await this.showManagedWorktree(
      `workspace:${change.workspaceId}`,
      LOCAL_EXECUTION_HOST_ID
    )
    const repo = store
      .getRepos()
      .find(
        (entry) =>
          entry.id === row.repoId && getRepoExecutionHostId(entry) === LOCAL_EXECUTION_HOST_ID
      )
    if (!repo || row.workspaceId !== change.workspaceId) {
      throw new Error('Workspace is not managed by this host.')
    }
    const { changeWorkspaceMember } = await import('./task-folder/change-workspace-member')
    const result = await changeWorkspaceMember(store, repo, row.id, change)
    invalidateAuthorizedRootsCacheForRepo(store, repo)
    this.invalidateResolvedWorktreeCache()
    const affected = new Set([repo.id])
    for (const member of [...(row.taskFolderMembers ?? []), ...result.members]) {
      if (member.repoId) {
        affected.add(member.repoId)
      }
    }
    for (const id of affected) {
      this.invalidateWorktreeScanCacheForRepo(id)
      this.notifyWorktreesChanged(id)
    }
    return result
  }

  countUnreadWorkspaces(): number {
    return countUnreadWorkspaces(this.store)
  }

  /** Every unread write (window, phone, CLI, activation) lands in a workspace record; activity stamps that keep the flags are skipped. */
  onUnreadStateWritten(listener: () => void): () => void {
    return (
      this.store?.onStateWritten?.((domains, options) => {
        if (!options?.preservesUnreadState && writesWorkspaceRecords(domains)) {
          listener()
        }
      }) ?? (() => {})
    )
  }

  recordOptimisticReconcileToken(worktreeId: string): string {
    return this.worktreeBaseReconciliation.recordToken(worktreeId)
  }

  clearOptimisticReconcileToken(worktreeId: string): void {
    this.worktreeBaseReconciliation.clearToken(worktreeId)
  }

  emitWorktreeBaseStatus(event: WorktreeBaseStatusEvent): void {
    this.worktreeBaseReconciliation.emitStatus(event)
  }

  async reconcileWorktreeBaseStatus(args: {
    repoId: string
    repoPath: string
    worktreeId: string
    base: RemoteTrackingBase
    branchName: string
    createdBaseSha: string
    token: string
    fetchPromise: Promise<RemoteFetchResult>
  }): Promise<void> {
    await this.worktreeBaseReconciliation.reconcile(args)
  }

  /** Null means unknown HEAD drift and permits dispatch; only confirmed staleness refuses (§3.1). */
  async probeWorktreeDrift(worktreeSelector: string): Promise<{
    base: string
    behind: number
    recentSubjects: string[]
  } | null> {
    const { probeRuntimeWorktreeDrift } = await import('./metadata/runtime-worktree-drift-probe')
    return probeRuntimeWorktreeDrift({
      selector: worktreeSelector,
      store: this.store ? this.requireStore() : null,
      resolveWorktree: (selector) => this.resolveGitWorktreeSelector(selector),
      resolveRemoteTrackingBase: (repoPath, base, options) =>
        this.resolveRemoteTrackingBase(repoPath, base, options),
      fetchRemote: (repoPath, remote, options) =>
        this.fetchRemoteWithCache(repoPath, remote, options)
    })
  }

  /** A teammate's write leaves the owner's unread mark (rule 6). */
  async updateManagedWorktreeMeta(
    worktreeSelector: string,
    requested: Omit<Partial<WorktreeMeta>, 'pushTarget'> & {
      pushTarget?: GitPushTarget | null
      /** Paired Hand to bot owner stamp; verified against this store's installationId. */
      handedOverBotOwner?: WorkspaceBotOwner
      lineage?: {
        parentWorktree?: string
        matchFolderWorkspaces?: boolean
        crossStoreParent?: CrossStoreParentRef
        crossStoreParentIsBotHome?: true
        noParent?: boolean
      }
    },
    writer: RpcCallerScope | undefined
  ) {
    if (!this.store) {
      throw new Error('runtime_unavailable')
    }
    const updates = ownsHostReadMarks(writer) ? requested : { ...requested, isUnread: undefined }
    // A folder workspace's only lineage is its workspace link; other fields stay git-only as before.
    const { lineage, handedOverBotOwner, ...rest } = updates
    const folder =
      (lineage?.noParent === true || handedOverBotOwner !== undefined) &&
      Object.values(rest).every((value) => value === undefined)
        ? this.resolveFolderWorkspaceSelector(worktreeSelector)
        : null
    if (folder) {
      if (lineage?.noParent === true) {
        const folderKey = folderWorkspaceKey(folder.id)
        this.store.removeWorkspaceLineage?.((link) => link.childWorkspaceKey === folderKey)
        this.store.removeCrossStoreWorkspaceLineage?.(
          (link) => link.childWorkspaceKey === folderKey
        )
        if (!handedOverBotOwner) {
          this.store.updateFolderWorkspace?.(folder.id, { botOwner: undefined })
        }
      }
      if (handedOverBotOwner) {
        this.store.updateFolderWorkspace?.(folder.id, {
          botOwner: {
            installationId: handedOverBotOwner.installationId,
            botId: handedOverBotOwner.botId,
            how: 'handed-over'
          }
        })
      }
      this.invalidateResolvedWorktreeCache()
      this.notifyFolderWorkspaceChanged()
      return this.showManagedWorktree(worktreeSelector)
    }
    return updateRuntimeManagedWorktreeMetadata({
      selector: worktreeSelector,
      updates,
      store: this.store,
      ports: {
        resolveWorktree: (selector) => this.resolveGitWorktreeSelector(selector),
        resolveParent: (selector, options) => this.worktreeLineage.resolveParent(selector, options),
        validateParent: (worktree, parent) => this.worktreeLineage.validateParent(worktree, parent),
        readStoreInstallationId: () => this.worktreeLineage.readStoreInstallationId(),
        invalidateResolved: () => this.invalidateResolvedWorktreeCache(),
        invalidateScan: (repoId) => this.invalidateWorktreeScanCacheForRepo(repoId),
        notifyChanged: (repoId) => this.notifyWorktreesChanged(repoId),
        showWorktree: (selector) => this.showManagedWorktree(selector)
      }
    })
  }

  /** Drops every link and releases durable botOwner stamps under a deleted bot's home on this host. */
  releaseBotHome(
    botHomeKey: WorkspaceKey,
    homeInstallationId?: string,
    botId?: string,
    options?: { remote?: boolean }
  ): { released: number } {
    const store = this.requireStore()
    const releasedLineage = [
      ...(store.removeWorkspaceLineage?.((lineage) => lineage.parentWorkspaceKey === botHomeKey) ??
        []),
      ...(homeInstallationId
        ? (store.removeCrossStoreWorkspaceLineage?.(
            ({ parent }) =>
              parent.workspaceKey === botHomeKey && parent.installationId === homeInstallationId
          ) ?? [])
        : [])
    ]
    const releasedKeys = new Set<string>(releasedLineage)
    for (const key of releaseBotHomeOwners({
      store,
      homeInstallationId,
      botId,
      remote: options?.remote
    })) {
      releasedKeys.add(key)
    }
    if (releasedKeys.size === 0) {
      return { released: 0 }
    }
    this.invalidateResolvedWorktreeCache()
    this.notifyFolderWorkspaceChanged()
    const repoIds = new Set(
      [...releasedKeys].flatMap((key) => {
        const parsed = parseWorkspaceKey(key)
        return parsed?.type === 'worktree' ? [getRepoIdFromWorktreeId(parsed.worktreeId)] : []
      })
    )
    for (const repoId of repoIds) {
      this.notifyWorktreesChanged(repoId)
    }
    return { released: releasedKeys.size }
  }

  persistManagedWorktreeSortOrder(
    orderedIds: string[],
    hostIds?: readonly string[]
  ): { updated: number } {
    if (!this.store) {
      throw new Error('runtime_unavailable')
    }
    return persistRuntimeManagedWorktreeSortOrder({
      orderedIds,
      hostIds,
      store: this.store,
      invalidateResolved: () => this.invalidateResolvedWorktreeCache(),
      notifyChanged: (repoId, sortOrders) =>
        this.notifyWorktreesChanged(
          repoId,
          sortOrders
            ? { invalidateGitScans: false, sortOrderOnly: true, sortOrders }
            : { invalidateGitScans: false }
        )
    })
  }
}
