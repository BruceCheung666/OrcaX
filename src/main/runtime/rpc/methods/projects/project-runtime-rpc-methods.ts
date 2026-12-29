import { defineMethod, notShared } from '../../core'
import { withWorkspaceMutation } from '../../../workspaces/task-folder/workspace-mutation'
import {
  ProjectResourcesParams,
  ProjectSetDirectoryParams,
  ProjectResourceChangeParams,
  WorkspaceProjectCreateParams
} from '#shared/rpc-contract/workspaces/workspace-params'
import { projectRemovalRpcCaller } from '../../callers/rpc-caller-identity'
import { ownerOnly } from '../bots/access/caller-gates'
import { refuseWindowsDriveGitMembers } from '../../../repositories/windows-drive-folder-exemption'
import { projectRepoResultVisibilityForClient } from '../../workspace-client-views/repo-visibility-projection'
import { getHostProjectSecretBindingStore } from '../../../../credentials/project-secrets/host-project-secret-binding-store'
import {
  ProjectList,
  ProjectReadInlineIcons,
  ProjectHostSetupClone,
  ProjectHostSetupCreate,
  ProjectHostSetupDelete,
  ProjectHostSetupExistingFolder,
  ProjectHostSetupUpdate,
  ProjectProbeMemberPath,
  ProjectSecretBindingDelete,
  ProjectSecretBindingSet,
  ProjectSecretBindingsList,
  ProjectSecretsReadinessCheck,
  ProjectUpdate
} from '../../../../../shared/rpc-contract/projects/project-runtime-params'
import {
  projectCatalogIcons,
  readCatalogIcons
} from '../../workspace-client-views/deferred-catalog-icons'

export const PROJECT_RUNTIME_METHODS = [
  defineMethod({
    name: 'project.create',
    ...notShared('workspace'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: WorkspaceProjectCreateParams,
    handler: async (params, context) => {
      if (params.directory && /[\\/]/.test(params.directory)) {
        ownerOnly(
          context,
          'Use a single project directory name under the configured workspace root.'
        )
      }
      return {
        project: await context.runtime.parts.workspaceCreation.projects.createWorkspaceProject(
          params.name,
          params.repoIds,
          params.directory
        )
      }
    }
  }),
  defineMethod({
    name: 'project.setDirectory',
    ...notShared('workspace'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSetDirectoryParams,
    handler: async ({ projectId, directory }, context) => {
      ownerOnly(context, 'Only the host owner can change the project directory.')
      const { setProjectDirectory } =
        await import('../../../workspaces/creation/project-workspace-host')
      const { runtime } = context
      return setProjectDirectory(
        runtime.parts.host.requireStore(),
        projectId,
        directory,
        (repoId, worktreeBasePath) => runtime.updateRepo(`id:${repoId}`, { worktreeBasePath })
      )
    }
  }),
  defineMethod({
    name: 'project.resources',
    ...notShared('workspace'),
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: ProjectResourcesParams,
    handler: ({ projectId }, { runtime }) =>
      runtime.parts.workspaceCreation.projects.getProjectResources(projectId)
  }),
  defineMethod({
    name: 'project.changeResource',
    ...notShared('workspace'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectResourceChangeParams,
    // Limit CLI edits to registered resources. General project config and path changes remain owner-only.
    handler: (params, { runtime }) =>
      withWorkspaceMutation(`project:${params.projectId}`, async () => {
        const { planProjectResourceChange } =
          await import('../../../workspaces/creation/project-workspace-host')
        const updates = await planProjectResourceChange(runtime.parts.host.requireStore(), params)
        runtime.updateProject(params.projectId, updates)
        return runtime.parts.workspaceCreation.projects.getProjectResources(params.projectId)
      })
  }),
  defineMethod({
    name: 'project.list',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: ProjectList,
    handler: (params, { runtime }) => {
      runtime.parts.projects.enrichMissingRepoGitRemoteIdentities()
      const { rows, ...icons } = projectCatalogIcons(
        runtime.listProjects(),
        params.deferInlineIcons
      )
      return { projects: rows, ...icons }
    }
  }),
  defineMethod({
    name: 'project.readInlineIcons',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectReadInlineIcons,
    handler: ({ ids }, { runtime }) =>
      readCatalogIcons(
        [...runtime.parts.catalog.listVisibleRepos(), ...runtime.listProjects()],
        ids
      )
  }),
  defineMethod({
    name: 'project.probeMemberPath',
    ...notShared('workspace'),
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectProbeMemberPath,
    handler: async ({ path }, context) => {
      ownerOnly(context, 'Only the host owner can inspect project member paths.')
      const { probeProjectMemberPath } =
        await import('../../../workspaces/creation/probe-project-member-path')
      return probeProjectMemberPath(path)
    }
  }),
  defineMethod({
    name: 'project.update',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectUpdate,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can update project configuration.')
      // Members are validated before any write; a Git member never sources from a Windows drive.
      await refuseWindowsDriveGitMembers(
        params.updates.members,
        (repoId) => context.runtime.parts.host.requireStore().getRepo(repoId)?.path
      )
      return {
        project: context.runtime.updateProject(params.projectId, params.updates)
      }
    }
  }),
  defineMethod({
    name: 'projectHostSetup.list',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'execution-host', teammate: 'refused' },
    params: null,
    handler: (_params, { runtime }) => {
      runtime.parts.projects.enrichMissingRepoGitRemoteIdentities()
      return { setups: runtime.listVisibleProjectHostSetups() }
    }
  }),
  defineMethod({
    name: 'projectHostSetup.create',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectHostSetupCreate,
    handler: (params, { runtime }) => ({
      result: runtime.createProjectHostSetup(params)
    })
  }),
  defineMethod({
    name: 'projectHostSetup.setupExistingFolder',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectHostSetupExistingFolder,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.setupProjectExistingFolder(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.clone',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectHostSetupClone,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.setupProjectClone(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.update',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectHostSetupUpdate,
    handler: async (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        await context.runtime.updateProjectHostSetup(params),
        context
      )
    })
  }),
  defineMethod({
    name: 'projectHostSetup.delete',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectHostSetupDelete,
    handler: (params, context) => ({
      result: projectRepoResultVisibilityForClient(
        context.runtime.deleteProjectHostSetup(params, projectRemovalRpcCaller(context)),
        context
      )
    })
  }),
  defineMethod({
    name: 'project.listSecretBindings',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSecretBindingsList,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can inspect project secret bindings.')
      return {
        bindings: await getHostProjectSecretBindingStore().listSummaries(params.projectId)
      }
    }
  }),
  defineMethod({
    name: 'project.setSecretBinding',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSecretBindingSet,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can modify project secret bindings.')
      const project = context.runtime.listProjects().find((entry) => entry.id === params.projectId)
      return {
        binding: await getHostProjectSecretBindingStore().setBinding(
          params,
          project?.config?.secretConnectors ?? {}
        )
      }
    }
  }),
  defineMethod({
    name: 'project.deleteSecretBinding',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSecretBindingDelete,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can delete project secret bindings.')
      return {
        deleted: await getHostProjectSecretBindingStore().deleteBinding(
          params.projectId,
          params.name
        )
      }
    }
  }),
  defineMethod({
    name: 'project.checkSecretsReadiness',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: ProjectSecretsReadinessCheck,
    handler: async (params, context) => {
      ownerOnly(context, 'Only the host owner can check project secret readiness.')
      const project = context.runtime.listProjects().find((entry) => entry.id === params.projectId)
      return getHostProjectSecretBindingStore().checkReadiness({
        projectId: params.projectId,
        declarations: params.declarations,
        connectors: project?.config?.secretConnectors,
        fresh: params.fresh
      })
    }
  })
]
