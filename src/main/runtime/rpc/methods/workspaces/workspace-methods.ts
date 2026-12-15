import { defineMethod, notShared } from '../../core'
import { ownerOnly } from '../bots-caller-gates'
import { defineLayoutWriteMethod } from '../../layout-write-method'
import { resolveRpcWorkspaceCreatorProvenance } from '../../callers/workspace-creator-context'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { worktreeCreateDedupeOptions } from '../../../workspaces/creation/worktree-create-idempotency'
import {
  WorkspaceCreateParams,
  WorkspacePreviewParams,
  WorkspaceMemberChangeParams,
  WorkspaceSetArchivedParams,
  WorkspaceListParams,
  WorkspaceShowParams
} from '../../../../../shared/rpc-contract/workspaces/workspace-params'

export const WORKSPACE_METHODS = [
  defineMethod({
    name: 'workspace.preview',
    ...notShared('workspace'),
    params: WorkspacePreviewParams,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can preview project directories.')
      const { previewWorkspaceNames } =
        await import('../../../workspaces/creation/workspace-name-preview')
      return previewWorkspaceNames(context.runtime.requireStore(), params)
    }
  }),
  defineLayoutWriteMethod({
    name: 'workspace.create',
    ...notShared('workspace'),
    params: WorkspaceCreateParams,
    handler: async (params, context) =>
      context.runtime.dedupeWorktreeCreate(
        worktreeCreateDedupeOptions(params, context.pairedDeviceId),
        () =>
          context.runtime.createProjectWorkspace(
            params,
            resolveRpcWorkspaceCreatorProvenance(context)
          )
      )
  }),
  defineMethod({
    name: 'workspace.list',
    ...notShared('workspace'),
    params: WorkspaceListParams,
    handler: (params, { runtime }) => runtime.listProjectWorkspaces(params.projectId)
  }),
  defineMethod({
    name: 'workspace.show',
    ...notShared('workspace'),
    params: WorkspaceShowParams,
    handler: async (params, { runtime }) => {
      const { workspace } = await runtime.showManagedWorktree(
        `workspace:${params.workspaceId}`,
        LOCAL_EXECUTION_HOST_ID
      )
      if (!workspace) {
        throw new Error('Workspace not found')
      }
      return { workspace }
    }
  }),
  defineMethod({
    name: 'workspace.setArchived',
    ...notShared('workspace'),
    params: WorkspaceSetArchivedParams,
    handler: (params, { runtime, callerScope }) =>
      runtime.setWorkspaceArchived(params.workspaceId, params.archived, callerScope)
  }),
  defineMethod({
    name: 'workspace.changeMember',
    ...notShared('workspace'),
    params: WorkspaceMemberChangeParams,
    handler: (params, { runtime }) => runtime.changeWorkspaceMember(params)
  })
]
