import { useEffect, useState } from 'react'
import * as z from 'zod'
import { getProjectIdentityKey } from '../../../../../src/shared/project/host-setup/project-host-setup-projection'
import { editWorkspacePlan } from '../../../../../src/shared/workspace/naming/workspace-directory'
import {
  WORKSPACE_RESOURCE_MODES,
  type WorkspaceNaming,
  type WorkspacePlan
} from '../../../../../src/shared/workspace/workspace'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import type { MobileComposerCreateSelection } from '../../source-selection/mobile-composer-source-types'
import type { MobileWorkspaceRepo, NewWorktreeModalProps } from '../forms/new-worktree-modal-types'
import { useWorkspaceRepos } from '../forms/WorkspaceRepoPicker'
import type { useNewWorktreeRuntimeCapabilities } from '../worktree-create-capability'

const catalogSchema = z.object({
  projectId: z.string(),
  workspaceRoot: z.string().optional(),
  resources: z.array(
    z.object({
      id: z.string(),
      displayName: z.string(),
      kind: z.enum(['git', 'folder']),
      defaultBaseBranch: z.string().optional(),
      sparsePresets: z
        .array(
          z.object({
            id: z.string(),
            name: z.string(),
            directories: z.array(z.string())
          })
        )
        .optional(),
      repoId: z.string().optional()
    })
  ),
  templates: z.array(
    z.object({
      name: z.string(),
      resources: z.array(
        z.object({
          resourceId: z.string(),
          sparsePresetId: z.string().optional(),
          mode: z.enum(WORKSPACE_RESOURCE_MODES).optional(),
          branch: z.string().optional(),
          baseRef: z.string().optional()
        })
      )
    })
  )
})
const resourcesRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'project.resources-for-new-workspace',
    method: 'project.resources',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('workspace-resources', catalogSchema)
  })
)

type Selection = {
  repoId: string
  catalog: z.infer<typeof catalogSchema>
  plan?: WorkspacePlan
}

export function useWorkspacePickers(
  {
    visible,
    hostId,
    folderLaunch
  }: Pick<NewWorktreeModalProps, 'visible' | 'hostId' | 'folderLaunch'>,
  client: RpcClient | null,
  repo: MobileWorkspaceRepo | null,
  capabilities: ReturnType<typeof useNewWorktreeRuntimeCapabilities>,
  source: MobileComposerCreateSelection | null | undefined,
  lockAutoSelection: () => void
) {
  const planRepo = folderLaunch || source ? null : repo
  const resourcePicker = useWorkspaceResources(
    client,
    planRepo,
    visible && capabilities.resourcesSupported,
    capabilities,
    lockAutoSelection
  )
  // Source-based creates and older hosts take repo choices instead of a workspace plan.
  const useRepoChoices = !resourcePicker && !(planRepo && capabilities.resourcesSupported)
  const repoSelection = useWorkspaceRepos(
    visible,
    client,
    hostId,
    visible && useRepoChoices ? repo : null,
    capabilities.taskFoldersSupported,
    source,
    lockAutoSelection
  )
  return { resourcePicker, repoSelection }
}

export function useWorkspaceResources(
  client: RpcClient | null,
  repo: MobileWorkspaceRepo | null,
  enabled: boolean,
  {
    namingSupported,
    memberExistingBranchSupported
  }: Pick<
    ReturnType<typeof useNewWorktreeRuntimeCapabilities>,
    'namingSupported' | 'memberExistingBranchSupported'
  >,
  lockAutoSelection: () => void
) {
  const [selection, setSelection] = useState<Selection | null>(null)
  const projectId = repo ? getProjectIdentityKey(repo) : null
  const repoId = repo?.id
  useEffect(() => {
    if (!client || !projectId || !repoId || !enabled) {
      return
    }
    let current = true
    void resourcesRead
      .request(client, { projectId })
      .then((reply) => {
        if (!current) {
          return
        }
        const result = resourcesRead.interpret(reply)
        if (result.accepted && result.value.projectId === projectId) {
          setSelection((previous) => ({
            repoId,
            catalog: result.value,
            ...(previous?.repoId === repoId && previous.catalog.projectId === projectId
              ? { plan: previous.plan }
              : {})
          }))
        }
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [client, enabled, projectId, repoId])
  if (
    !repo ||
    !selection ||
    selection.repoId !== repoId ||
    selection.catalog.projectId !== projectId ||
    (!enabled && !selection.plan)
  ) {
    return null
  }
  const { resources, templates } = selection.catalog
  if (
    !selection.plan &&
    ((!resources.length && !(repo.workspaceProjectId && namingSupported)) ||
      (repo.kind !== 'folder' &&
        resources.length === 1 &&
        resources[0].repoId === repoId &&
        !templates.length))
  ) {
    return null
  }
  return {
    plan: selection.plan,
    namingSupported,
    memberExistingBranchSupported,
    showBranch: repo.kind === 'folder' && resources.some((entry) => entry.kind === 'git'),
    workspaceRoot: selection.catalog.workspaceRoot,
    resources,
    templates,
    choose: (choices: WorkspacePlan['resources'], naming?: WorkspaceNaming) => {
      lockAutoSelection()
      setSelection({
        ...selection,
        plan: editWorkspacePlan(selection.plan, selection.catalog.projectId, choices, naming)
      })
    }
  }
}
