import type {
  BaseRefDefaultResult,
  BaseRefSearchResult,
  Repo
} from '../../../shared/repository/repo-types'
import type { RuntimeRepoSearchRefs } from '../../../shared/worktree/catalog/runtime-worktree-contracts'
import { isFolderRepo } from '../../../shared/repository/repo-kind'
import {
  clampRepoSearchRefsLimit,
  getRepoSearchRefsProbeLimit,
  isRepoSearchRefsRequestLimit
} from '../../../shared/git/refs/repo-search-limits'
import type { RepoSearchRefSelectorForm } from '../../git/refs/resolution/legacy-ref-selectors'
import type { WorkspaceMember } from '#shared/workspace/workspace'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoRoutingConnectionId
} from '../../../shared/execution-host/execution-host'
import {
  blockedWslGitForPath,
  guardWslUncPathAccess,
  wslGitRuntimeDistro
} from '../../wsl/filesystem/wsl-unc-access-gate'
import { wslBridgeOfflineSubjectOfPath } from '../../wsl/host-lifecycle/wsl-bridge-offline'
import {
  isLocalGitRuntimeRouterInstalled,
  WslGitSkippedError
} from '../../git/command-runner/host-routing/local-git-runtime-route'
import { isWorkspaceGitMemberId } from '#shared/workspace/workspace-git-member'
import type { RuntimeStore } from '../construction/runtime-store-contract'
import type { ResolvedWorktree } from '../workspaces/catalog/runtime-worktree-path-identity'

type RuntimeRepositoryRefQueryDependencies = {
  resolveRepo: (selector: string) => Promise<Repo>
  getStore: () => RuntimeStore | null
  resolveWorktree: (
    selector: string,
    host: typeof LOCAL_EXECUTION_HOST_ID
  ) => Promise<ResolvedWorktree>
}

export class RuntimeRepositoryRefQueries {
  constructor(private readonly deps: RuntimeRepositoryRefQueryDependencies) {}

  private async resolveRefSource(
    selector: string
  ): Promise<
    Pick<Repo, 'path' | 'connectionId' | 'executionHostId' | 'kind'> & { member?: WorkspaceMember }
  > {
    if (!isWorkspaceGitMemberId(selector)) {
      return this.deps.resolveRepo(selector)
    }
    const { getStore, resolveWorktree } = this.deps
    const store = getStore()
    if (!store) {
      throw new Error('Workspace repository lookup unavailable.')
    }
    const { resolveWorkspaceMemberGitTarget } =
      await import('../workspaces/source-control/workspace-member-git-target')
    const { worktree, member } = await resolveWorkspaceMemberGitTarget(store, selector, (id) =>
      resolveWorktree(`id:${id}`, LOCAL_EXECUTION_HOST_ID)
    )
    return { path: worktree.path, kind: 'git', executionHostId: LOCAL_EXECUTION_HOST_ID, member }
  }

  async search(
    repoSelector: string,
    query: string,
    limit: number,
    selectorForm: RepoSearchRefSelectorForm = 'canonical',
    namespace?: 'remote',
    // Cancels only this caller's short-name lookups; the shared snapshot read still completes for others.
    signal?: AbortSignal
  ): Promise<RuntimeRepoSearchRefs> {
    if (!isRepoSearchRefsRequestLimit(limit)) {
      throw new Error('invalid_limit')
    }
    const effectiveLimit = clampRepoSearchRefsLimit(limit)
    const probeLimit = getRepoSearchRefsProbeLimit(effectiveLimit)
    const repo = await this.resolveRefSource(repoSelector)
    if (isFolderRepo(repo)) {
      return { refs: [], truncated: false }
    }
    const includeQualifiedRefs = selectorForm !== 'unqualified'
    const forClient = async (rows: BaseRefSearchResult[]): Promise<BaseRefSearchResult[]> =>
      selectorForm === 'git-short'
        ? (await import('../../git/refs/resolution/legacy-ref-selectors')).toGitShortRefSelectors(
            repo.path,
            rows,
            signal
          )
        : rows
    if (namespace === 'remote') {
      if (getRepoRoutingConnectionId(repo)) {
        throw new Error('This project is not served by this host.')
      }
      const { searchRemoteRefPage } =
        await import('../../git/refs/resolution/repo-remote-ref-search')
      const page = await searchRemoteRefPage(repo.path, query, effectiveLimit, includeQualifiedRefs)
      const refDetails = await forClient(page.refDetails)
      return { ...page, refDetails, refs: refDetails.map((row) => row.refName), namespace }
    }
    // Unserved SSH hosts report no refs; never search local files for them.
    const refDetails = getRepoRoutingConnectionId(repo)
      ? []
      : await (
          await import('../../git/refs/resolution/repo-base-ref-search')
        ).searchBaseRefDetails(
          repo.path,
          query,
          probeLimit,
          includeQualifiedRefs,
          {},
          { rejectOnFailure: true }
        )
    const page = await forClient(refDetails.slice(0, effectiveLimit))
    return {
      refs: page.map((entry) => entry.refName),
      refDetails: page,
      // Cap-limited requests are truncated even if the repo has fewer refs than requested.
      truncated: limit > effectiveLimit || refDetails.length > effectiveLimit
    }
  }

  async getDefault(
    repoSelector: string,
    /** `wakeWslDistro`: a client's Retry, a user act that may start the stopped distro. */
    options: { wakeWslDistro?: boolean } = {}
  ): Promise<BaseRefDefaultResult> {
    const wake = options.wakeWslDistro === true
    const repo = await this.resolveRefSource(repoSelector)
    if (isFolderRepo(repo)) {
      return { defaultBaseRef: null, remoteCount: 0 }
    }
    if (getRepoRoutingConnectionId(repo)) {
      return { defaultBaseRef: null, remoteCount: 0 }
    }
    // A client's Settings pane must not start this host's stopped distro over `\\wsl.localhost`.
    // Retry goes ahead whatever WSL answers, so it asks only what needs no wsl.exe list.
    const blocked = wake ? null : await blockedWslGitForPath(repo.path)
    if (blocked?.state === 'offline' || (wake && wslBridgeOfflineSubjectOfPath(repo.path))) {
      // An offline bridge project: unknown for good this run, so nothing re-asks.
      return { defaultBaseRef: null, remoteCount: 0 }
    }
    if (blocked) {
      // Optional, so older clients read plain unknown; newer ones re-ask while it is set.
      return {
        defaultBaseRef: null,
        remoteCount: 0,
        refusedWslDistro: blocked.distro,
        refusedWslDistroState: blocked.state
      }
    }
    const [{ gitExecOptions, readDefaultBaseRefWithLocalGit }, { snapshotRemoteNames }] =
      await Promise.all([
        import('../../git/refs/resolution/repo-default-base-ref'),
        import('../../git/refs/snapshot/branch-ref-snapshot')
      ])
    // Opening a picker is no user act: the router's distro check backs the gate above.
    const git =
      !wake && isLocalGitRuntimeRouterInstalled() ? { admissionTier: 'background' as const } : {}
    // A refused read is unknown, never "no default" or "no remotes".
    const rethrowSkip = (error: unknown): void => {
      if (error instanceof WslGitSkippedError) {
        throw error
      }
    }
    const member = repo.member
    const read = (): Promise<[string | null, string[], string | undefined]> =>
      Promise.all([
        readDefaultBaseRefWithLocalGit(gitExecOptions(repo.path, git)).catch((error) => {
          rethrowSkip(error)
          return null
        }),
        snapshotRemoteNames(repo.path, git).catch((error: unknown): string[] => {
          rethrowSkip(error)
          console.warn('[getRemoteCount] git remote failed', { path: repo.path, err: error })
          return []
        }),
        member
          ? import('../workspaces/source-control/member-creation-base').then(
              ({ readMemberCreationBase }) => readMemberCreationBase(member)
            )
          : undefined
      ])
    try {
      const [defaultBaseRef, remoteNames, memberCreationBaseRef] = wake
        ? await guardWslUncPathAccess(repo.path, read, {
            wake: true,
            wslDistro: wslGitRuntimeDistro(repo.path)
          })
        : await read()
      return {
        defaultBaseRef,
        remoteCount: remoteNames.length,
        ...(memberCreationBaseRef ? { memberCreationBaseRef } : {})
      }
    } catch (error) {
      if (error instanceof WslGitSkippedError) {
        // Admission can't tell a stopped distro from one WSL gave no answer about.
        return {
          defaultBaseRef: null,
          remoteCount: 0,
          refusedWslDistro: error.distro,
          refusedWslDistroState: 'unverifiable'
        }
      }
      throw error
    }
  }
}
