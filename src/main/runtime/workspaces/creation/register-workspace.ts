import { initializeWorkspaceSkills } from '../../../skills/library/library-store'
import path from 'node:path'
import { getWorktreeCreationLayout } from '../../../ipc/worktrees/paths/worktree-logic'
import { directoryReservations } from './managed-workspace-directory'
import { hostWorktreeTargetForRepo } from '../../../persistence/host-qualified-worktree-meta'
import {
  materializeManagedWorkspace,
  persistWithTaskFolderRollback,
  taskFolderMetaFields
} from '../task-folder/plain-folder-task-folder-plan'
import { composeWorktreeId } from '../../../../shared/worktree/id'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { randomUUID } from 'node:crypto'
import { getProjectHostSetupWorktreeMeta } from '../../../../shared/project/host-setup/project-host-setup-lookup'
import { resolveWorktreeCreateDisplayNameRequest } from '../../../ipc/worktrees/creation/worktree-display-name'
import type { ManagedWorkspacePlan } from '../task-folder/workspace-plan'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import type { RuntimeManagedWorktreeCreateArgs } from './runtime-managed-worktree-create-types'
import { getRuntimeFolderWorkspaceInstanceId } from '../catalog/runtime-folder-workspace'

export async function registerWorkspace({
  request,
  repo,
  store,
  plan,
  source
}: {
  request: Omit<RuntimeManagedWorktreeCreateArgs, 'repoSelector' | 'lineage' | 'startup'>
  repo: Repo
  store: RuntimeStore
  plan?: ManagedWorkspacePlan
  source: 'desktop' | 'runtime'
}) {
  const now = Date.now()
  const settings = store.getSettings()
  const instanceId = randomUUID()
  const displayNameRequest = resolveWorktreeCreateDisplayNameRequest(
    request.displayName,
    request.displayNameKind,
    request.name,
    request.cliProvenance?.kind === 'created-by-cli',
    request.nameWasGenerated === true
  )
  const resolvedFolderDisplayName = displayNameRequest.value
  const materializedTaskFolder = await materializeManagedWorkspace({
    plan,
    repo,
    settings: {
      ...settings,
      refreshLocalBaseRefOnWorktreeCreate:
        request.refreshLocalBaseRefOnWorktreeCreate ?? settings.refreshLocalBaseRefOnWorktreeCreate
    },
    requestedName: resolvedFolderDisplayName || request.name,
    branchNameOverride: request.branchNameOverride,
    baseBranch: request.baseBranch,
    isReserved: plan ? directoryReservations(store, repo) : undefined,
    fallbackId: instanceId
  })
  const worktreeId =
    materializedTaskFolder && !isFolderRepo(repo)
      ? composeWorktreeId(repo.id, materializedTaskFolder.taskFolderRoot)
      : getRuntimeFolderWorkspaceInstanceId(repo, instanceId)
  const meta = await persistWithTaskFolderRollback(materializedTaskFolder, async () => {
    if (!request.botOwner) {
      await initializeWorkspaceSkills(store, repo, instanceId, request.librarySkillIds)
    }
    return store.setWorktreeMeta(hostWorktreeTargetForRepo(worktreeId, repo), {
      instanceId,
      ...getProjectHostSetupWorktreeMeta(store.getProjectHostSetups?.() ?? [], repo),
      ...taskFolderMetaFields(materializedTaskFolder, resolvedFolderDisplayName || request.name),
      ...(displayNameRequest.kind === 'user' && resolvedFolderDisplayName
        ? { displayNameIsPinned: true }
        : {}),
      lastActivityAt: now,
      createdAt: now,
      orcaCreatedAt: now,
      orcaCreationSource: source,
      orcaCreationWorkspaceLayout: materializedTaskFolder
        ? { path: path.dirname(materializedTaskFolder.taskFolderRoot), nestWorkspaces: false }
        : getWorktreeCreationLayout(repo, settings),
      automationProvenance: request.automationProvenance,
      cliProvenance: request.cliProvenance,
      orchestrationProvenance: request.orchestrationProvenance,
      botOwner: request.botOwner,
      creatorProvenance: request.creatorProvenance ?? { kind: 'host' },
      ...(request.linkedIssue !== undefined ? { linkedIssue: request.linkedIssue } : {}),
      ...(request.linkedPR !== undefined ? { linkedPR: request.linkedPR } : {}),
      ...(request.linkedLinearIssue !== undefined
        ? { linkedLinearIssue: request.linkedLinearIssue }
        : {}),
      ...(request.linkedLinearIssueWorkspaceId !== undefined
        ? { linkedLinearIssueWorkspaceId: request.linkedLinearIssueWorkspaceId }
        : {}),
      ...(request.linkedLinearIssueOrganizationUrlKey !== undefined
        ? { linkedLinearIssueOrganizationUrlKey: request.linkedLinearIssueOrganizationUrlKey }
        : {}),
      ...(request.linkedGitLabIssue !== undefined
        ? { linkedGitLabIssue: request.linkedGitLabIssue }
        : {}),
      ...(request.linkedGitLabMR !== undefined ? { linkedGitLabMR: request.linkedGitLabMR } : {}),
      ...(request.linkedBitbucketPR !== undefined
        ? { linkedBitbucketPR: request.linkedBitbucketPR }
        : {}),
      ...(request.linkedAzureDevOpsPR !== undefined
        ? { linkedAzureDevOpsPR: request.linkedAzureDevOpsPR }
        : {}),
      ...(request.linkedGiteaPR !== undefined ? { linkedGiteaPR: request.linkedGiteaPR } : {}),
      ...(request.linkedCodeCommitPR !== undefined
        ? { linkedCodeCommitPR: request.linkedCodeCommitPR }
        : {}),
      ...(request.linkedWorkItem !== undefined ? { linkedWorkItem: request.linkedWorkItem } : {}),
      ...(request.linkedItems !== undefined ? { linkedItems: request.linkedItems } : {}),
      ...(request.linkedTaskSourceContext !== undefined
        ? { linkedTaskSourceContext: request.linkedTaskSourceContext }
        : {}),
      ...(request.createdWithAgent ? { createdWithAgent: request.createdWithAgent } : {}),
      ...(request.comment !== undefined ? { comment: request.comment } : {}),
      ...(request.manualOrder !== undefined ? { manualOrder: request.manualOrder } : {}),
      ...(request.workspaceStatus !== undefined ? { workspaceStatus: request.workspaceStatus } : {})
    })
  })
  return { worktreeId, meta, materializedTaskFolder }
}
