import type { Project } from '#shared/project/project-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  getRepoExecutionHostId
} from '#shared/execution-host/execution-host'
import {
  workspaceOf,
  registeredProjectResource,
  type ProjectResources,
  projectResources
} from '#shared/project/project-resources'
import type { WorkspaceNaming, WorkspaceResourceChoice } from '#shared/workspace/workspace'
import type { Worktree } from '#shared/worktree/types'
import type { ManagedWorktreeCreation } from './managed-worktree-creation'
import type { WorkspaceCreationsDeps } from './workspace-creations-contract'

export class RuntimeProjectWorkspaces {
  constructor(
    private readonly deps: Pick<WorkspaceCreationsDeps, 'host' | 'events' | 'catalog'>,
    private readonly createManagedWorktree: ManagedWorktreeCreation['create']
  ) {}

  async createWorkspaceProject(
    name: string,
    repoIds: readonly string[] = [],
    directory?: string
  ): Promise<Project> {
    const store = this.deps.host.requireStore()
    if (new Set(repoIds).size !== repoIds.length) {
      throw new Error('Duplicate project resources.')
    }
    const repos = store.getRepos()
    const members = repoIds.map((id) => {
      const repo = repos.find(
        (entry) => entry.id === id && getRepoExecutionHostId(entry) === LOCAL_EXECUTION_HOST_ID
      )
      if (!repo || repo.workspaceProjectId) {
        throw new Error(`Unknown local resource: ${id}`)
      }
      return registeredProjectResource(repo, true)
    })
    const { createWorkspaceProject } = await import('./project-workspace-host')
    const project = await createWorkspaceProject(store, { displayName: name, members }, directory)
    this.deps.catalog.invalidateResolvedWorktreeCache()
    this.deps.events.notifyReposChanged()
    return project
  }

  async getProjectResources(projectId: string): Promise<ProjectResources> {
    const { projectHost } = await import('./project-workspace-host')
    const { managedWorkspaceRoot } = await import('./managed-workspace-directory')
    const store = this.deps.host.requireStore()
    const project = store.getProjects?.().find((entry) => entry.id === projectId)
    if (!project) {
      throw new Error('Project not found')
    }
    const host = projectHost(store, projectId)
    if (!host && !project.isStandalone) {
      throw new Error('The project has no local workspace host.')
    }
    return {
      projectId,
      ...(host ? { workspaceRoot: managedWorkspaceRoot(host, store.getSettings()) } : {}),
      resources: host ? projectResources(project, host) : (project.members ?? []),
      templates: project.config?.workspaceTemplates ?? []
    }
  }

  async createProjectWorkspace(
    input: WorkspaceNaming & {
      projectId: string
      name: string
      resources?: WorkspaceResourceChoice[]
      template?: string
    },
    creatorProvenance?: Worktree['creatorProvenance']
  ) {
    const store = this.deps.host.requireStore()
    const project = store.getProjects?.().find((entry) => entry.id === input.projectId)
    if (!project) {
      throw new Error('Project not found')
    }
    if (input.template && input.resources) {
      throw new Error('Choose a workspace template or individual resources.')
    }
    const template = input.template
      ? project.config?.workspaceTemplates?.find((entry) => entry.name === input.template)
      : undefined
    if (input.template && !template) {
      throw new Error('Workspace template not found.')
    }
    const { ensureProjectWorkspaceHost } = await import('./project-workspace-host')
    const repo = await ensureProjectWorkspaceHost(store, project)
    const resources =
      input.resources ??
      template?.resources ??
      projectResources(project, repo).map((entry) => ({ resourceId: entry.id }))
    const result = await this.createManagedWorktree({
      repoSelector: { selector: `id:${repo.id}`, hostId: LOCAL_EXECUTION_HOST_ID },
      name: input.name,
      workspacePlan: {
        projectId: project.id,
        resources,
        directory: input.directory,
        branch: input.branch
      },
      setupDecision: 'skip',
      creatorProvenance
    })
    return {
      workspace: workspaceOf(result.worktree, repo, project),
      ...(result.warning ? { warning: result.warning } : {})
    }
  }

  async listProjectWorkspaces(projectId?: string) {
    const store = this.deps.host.requireStore()
    const projects = new Map((store.getProjects?.() ?? []).map((entry) => [entry.id, entry]))
    const setups = new Map(
      (store.getProjectHostSetups?.() ?? [])
        .filter((entry) => entry.hostId === LOCAL_EXECUTION_HOST_ID)
        .map((entry) => [entry.repoId, entry.projectId])
    )
    const repos = new Map(
      store
        .getRepos()
        .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
        .map((repo) => [repo.id, repo])
    )
    const { worktrees, truncated } = await this.deps.catalog.managedWorktreeQueries.list(
      undefined,
      Number.MAX_SAFE_INTEGER
    )
    const workspaces = worktrees.flatMap((row) => {
      if (row.hostId && row.hostId !== LOCAL_EXECUTION_HOST_ID) {
        return []
      }
      const repo = repos.get(row.repoId)
      const project = projects.get(row.projectId ?? setups.get(row.repoId) ?? '')
      return repo && project && (!projectId || project.id === projectId)
        ? [workspaceOf(row, repo, project)]
        : []
    })
    return { workspaces, truncated }
  }
}
