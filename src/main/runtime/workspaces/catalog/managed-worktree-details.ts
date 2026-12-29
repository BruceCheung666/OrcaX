import { workspaceOf } from '#shared/project/project-resources'
import { getRepoExecutionHostId } from '#shared/execution-host/execution-host'
import { getWorkspaceAttachments } from '#shared/workspace-attachments/workspace-attachments'
import { worktreeWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { ResolvedWorktree } from './runtime-worktree-path-identity'

/** A worktree row with its linked items and its parents, on this machine and on others. */
export function managedWorktreeDetails(store: RuntimeStore | null, worktree: ResolvedWorktree) {
  const repo = store
    ?.getRepos()
    .find(
      (entry) =>
        entry.id === worktree.repoId &&
        (!worktree.hostId || getRepoExecutionHostId(entry) === worktree.hostId)
    )
  const projects = store?.getProjects?.() ?? []
  const projectId =
    worktree.projectId ??
    (projects.length > 0 &&
      repo &&
      store
        ?.getProjectHostSetups?.()
        .find((setup) => setup.repoId === repo.id && setup.hostId === getRepoExecutionHostId(repo))
        ?.projectId)
  const project = projects.find((entry) => entry.id === projectId)
  const childKey = worktreeWorkspaceKey(worktree.id)
  const crossStoreLineage = store?.getCrossStoreWorkspaceLineage(childKey)
  const workspaceLineage = store?.getWorkspaceLineage(childKey)
  const isSameStoreParent =
    workspaceLineage &&
    (!workspaceLineage.childInstanceId || workspaceLineage.childInstanceId === worktree.instanceId)
  return {
    ...worktree,
    ...(repo && project ? { workspace: workspaceOf(worktree, repo, project) } : {}),
    linkedItems: getWorkspaceAttachments(worktree),
    // This row's same-store parent record (a folder parent has no worktree lineage); a same-path
    // twin's record reads as none.
    workspaceLineage: isSameStoreParent ? workspaceLineage : null,
    // A parent on another machine; the same-store lineage fields stay null for it.
    ...(crossStoreLineage && crossStoreLineage.childInstanceId === worktree.instanceId
      ? { crossStoreLineage }
      : {})
  }
}
