import path from 'node:path'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { WorkspaceMemberChange } from '../../../../shared/workspace/workspace'
import {
  hostWorktreeTargetForRepo,
  readWorktreeMetaForRepo
} from '../../../persistence/host-qualified-worktree-meta'
import { assertWslMoveRepoWritable } from '../../../persistence/moving-wsl-projects/quiescence/wsl-move-scope-guard'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { withProjectWorktreeCreate } from '../../../workspaces/creation/worktree-create-in-flight'
import {
  assertCompanionMembersCleanForRemoval,
  cleanupCompanionMembersForWorktree
} from './project-worktree-companion-cleanup'
import { resolvePlainFolderMemberRelativePath } from './plain-folder-task-folder'
import {
  assertRealTaskFolderRoot,
  patchRealManifestFile,
  readPendingManifestState
} from './task-folder-symlink'
import { rollbackTaskFolderItems, type TaskFolderRollbackItem } from './task-folder-git'
import { provisionWorkspaceMember } from './workspace-member'
import { withWorkspaceMutation } from './workspace-mutation'
import { resolveManagedWorkspacePlan } from './workspace-plan'

export async function changeWorkspaceMember(
  store: RuntimeStore,
  repo: Repo,
  locator: string,
  change: WorkspaceMemberChange
) {
  if (getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID) {
    throw new Error('Use the host that owns the workspace.')
  }
  assertWslMoveRepoWritable(store, repo)
  return withProjectWorktreeCreate(repo, () =>
    withWorkspaceMutation(change.workspaceId, async () => {
      const read = () => readWorktreeMetaForRepo(store, locator, repo)
      const meta = read()
      if (
        !meta?.workspaceId ||
        meta.workspaceId !== change.workspaceId ||
        !meta.taskFolderRoot ||
        !meta.taskFolderMembers ||
        !meta.projectId ||
        meta.isArchived
      ) {
        throw new Error('This workspace is unavailable or has changed.')
      }
      const root = await assertRealTaskFolderRoot(meta.taskFolderRoot)
      if (!root) {
        throw new Error('Workspace directory is missing')
      }
      const manifest = path.join(root.rootPath, '.orca-task-folder.json')
      const state = await readPendingManifestState(manifest)
      if (state?.workspaceId !== change.workspaceId || state.cleanupPending) {
        throw new Error('The workspace directory changed or is being removed.')
      }
      const { resourceId, action } = change
      const attached = meta.taskFolderMembers.find((entry) => entry.memberId === resourceId)
      const failed = meta.workspaceFailures?.find((entry) => entry.resourceId === resourceId)
      const members = meta.taskFolderMembers.filter((entry) => entry.memberId !== resourceId)
      const workspaceFailures =
        meta.workspaceFailures?.filter((entry) => entry.resourceId !== resourceId) ?? []
      let rollback: TaskFolderRollbackItem | undefined
      let warning: string | undefined
      if (action === 'detach') {
        if (!attached && !failed) {
          throw new Error('Resource is not part of this workspace.')
        }
        if (attached) {
          const target = { members: [attached], anchorCheckoutPath: '' }
          await assertCompanionMembersCleanForRemoval(target)
          await cleanupCompanionMembersForWorktree({
            ...target,
            workspaceId: change.workspaceId,
            taskFolderRoot: root.rootPath,
            detachOnly: true,
            deleteBranch: false
          })
        }
      } else {
        if (attached || (action === 'retry' && !failed)) {
          throw new Error('Workspace membership changed. Refresh and try again.')
        }
        const previous = action === 'retry' ? failed : undefined
        const mode = change.mode ?? previous?.mode
        const inheritRefs = mode !== 'existing' && mode !== 'shared'
        const {
          branch = inheritRefs ? previous?.branch : undefined,
          sparsePresetId = inheritRefs ? previous?.sparsePresetId : undefined,
          baseRef = inheritRefs && mode !== 'existing-branch' ? previous?.baseRef : undefined
        } = change
        const plan = resolveManagedWorkspacePlan(store, repo, {
          workspacePlan: {
            projectId: meta.projectId,
            resources: [
              {
                resourceId,
                mode,
                branch: branch ?? undefined,
                sparsePresetId: sparsePresetId ?? undefined,
                baseRef: baseRef ?? undefined
              }
            ]
          }
        })
        const resource = plan?.resources[0]
        if (!plan || !resource) {
          throw new Error('Resource is no longer in this project.')
        }
        const used = new Set(members.map((entry) => entry.relativePath))
        const relativePath = resolvePlainFolderMemberRelativePath(plan.folderRoot, resource, used)
        const result = await provisionWorkspaceMember({
          root,
          relativePath,
          resource,
          prefixSettings: meta.workspaceBranchPrefix,
          branchName: meta.workspaceBranch ?? path.basename(root.rootPath),
          refreshRemoteBase: store.getSettings().refreshLocalBaseRefOnWorktreeCreate,
          onWarning: (message) => {
            warning = message
          }
        })
        rollback = result.rollback
        members.push({ ...result.member, attachedDynamically: true })
      }
      try {
        if (read()?.workspaceId !== change.workspaceId) {
          throw new Error('The workspace changed during the operation.')
        }
        store.setWorktreeMeta(hostWorktreeTargetForRepo(locator, repo), {
          taskFolderMembers: members,
          workspaceFailures
        })
      } catch (error) {
        if (rollback) {
          await rollbackTaskFolderItems([rollback], root.rootPath)
        }
        throw error
      }
      const extraRoots = members
        .filter((entry) => entry.kind === 'folder' || entry.mode === 'existing')
        .map((entry) => entry.sourcePath)
      await patchRealManifestFile(root, manifest, { members, extraRoots }).catch(() => {
        warning = 'Workspace membership was saved but its on-disk manifest could not be updated.'
      })
      return { members, workspaceFailures, ...(warning ? { warning } : {}) }
    })
  )
}
