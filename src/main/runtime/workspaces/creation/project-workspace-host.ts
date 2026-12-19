import {
  projectResources,
  registeredProjectResource,
  projectMembershipUpdate
} from '../../../../shared/workspace/workspace'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { refuseWindowsDriveGitMembers } from '../../repositories/windows-drive-folder-exemption'
import { randomUUID } from 'node:crypto'
import { rmdir } from 'node:fs/promises'
import type { Project, ProjectCreateArgs } from '../../../../shared/project/project-types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../shared/repository/repo-types'
import { resolveProjectDirectory } from './managed-workspace-directory'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { withWorkspaceMutation } from '../task-folder/workspace-mutation'

export function projectHost(store: RuntimeStore, projectId: string): Repo | undefined {
  const setups =
    store
      .getProjectHostSetups?.()
      .filter(
        (entry) =>
          entry.projectId === projectId &&
          entry.hostId === LOCAL_EXECUTION_HOST_ID &&
          entry.setupState === 'ready' &&
          entry.repoId
      ) ?? []
  const candidates = store
    .getRepos()
    .filter(
      (repo) =>
        getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID &&
        setups.some((entry) => entry.repoId === repo.id)
    )
  if (candidates.length > 1) {
    throw new Error('Choose a project host setup for this workspace.')
  }
  return candidates[0]
}

export async function ensureProjectWorkspaceHost(
  store: RuntimeStore,
  project: Project,
  directory?: string
): Promise<Repo> {
  const existing = projectHost(store, project.id)
  if (existing) {
    return existing
  }
  if (!project.isStandalone) {
    throw new Error('The project has no local workspace host.')
  }
  return withWorkspaceMutation(`project:${project.id}`, async () => {
    const id = randomUUID()
    const { root: storagePath } = await resolveProjectDirectory(
      store,
      project.displayName,
      directory
    )
    try {
      if (
        !store.getProjects?.().some((entry) => entry.id === project.id && entry.isStandalone) ||
        projectHost(store, project.id)
      ) {
        throw new Error('Project host configuration changed.')
      }
      // Older clients address the host by a folder registration. It contributes no implicit resource.
      const host: Repo = {
        id,
        workspaceProjectId: project.id,
        kind: 'folder',
        displayName: project.displayName,
        badgeColor: project.badgeColor,
        addedAt: Date.now(),
        path: storagePath,
        worktreeBasePath: storagePath
      }
      store.addRepo(host)
      return host
    } catch (error) {
      await rmdir(storagePath).catch(() => undefined)
      throw error
    }
  })
}

export async function createWorkspaceProject(
  store: RuntimeStore,
  args: ProjectCreateArgs,
  directory?: string
): Promise<Project> {
  if (!store.createProject) {
    throw new Error('This host does not support standalone projects.')
  }
  const repos = new Map(
    store
      .getRepos()
      .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
      .map((repo) => [repo.id, repo])
  )
  await refuseWindowsDriveGitMembers(args.members, (id) => repos.get(id)?.path)
  const project = store.createProject(args)
  try {
    await ensureProjectWorkspaceHost(store, project, directory)
  } catch (error) {
    if (!projectHost(store, project.id)) {
      store.deleteStandaloneProject?.({ projectId: project.id })
    }
    throw error
  }
  return project
}

export function setProjectDirectory(
  store: RuntimeStore,
  projectId: string,
  directory: string,
  update: (repoId: string, root: string) => Promise<unknown>
) {
  return withWorkspaceMutation(`project:${projectId}`, async () => {
    const host = projectHost(store, projectId)
    if (!host || host.workspaceProjectId !== projectId) {
      throw new Error('Only standalone projects have a project directory.')
    }
    if (directory === host.worktreeBasePath) {
      return { workspaceRoot: directory }
    }
    const original = directory === host.path
    const root = original
      ? host.path
      : (await resolveProjectDirectory(store, host.displayName, directory)).root
    try {
      const current = projectHost(store, projectId)
      if (current?.id !== host.id || current.worktreeBasePath !== host.worktreeBasePath) {
        throw new Error('Project host configuration changed.')
      }
      await update(host.id, root)
      return { workspaceRoot: root }
    } catch (error) {
      if (!original && store.getRepo(host.id)?.worktreeBasePath !== root) {
        await rmdir(root).catch(() => undefined)
      }
      throw error
    }
  })
}

export async function planProjectResourceChange(
  store: RuntimeStore,
  change: { projectId: string } & (
    | { action: 'add'; repoId: string }
    | { action: 'remove'; resourceId: string }
  )
) {
  const local = (id: string) =>
    store
      .getRepos()
      .find((repo) => repo.id === id && getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
  const candidate = change.action === 'add' ? local(change.repoId) : undefined
  if (candidate) {
    if (candidate.workspaceProjectId) {
      throw new Error('Workspace storage cannot be used as a project resource.')
    }
    await refuseWindowsDriveGitMembers([registeredProjectResource(candidate)], () => candidate.path)
    if (local(candidate.id)?.path !== candidate.path) {
      throw new Error('The registered resource changed. Refresh and try again.')
    }
  }
  const project = store.getProjects?.().find((entry) => entry.id === change.projectId)
  if (!project) {
    throw new Error('Project not found')
  }
  const host = projectHost(store, project.id)
  if (!host && !project.isStandalone) {
    throw new Error('The project has no local workspace host.')
  }
  const resources = host ? projectResources(project, host) : (project.members ?? [])
  if (change.action === 'remove') {
    if (resources.some((entry) => entry.id === change.resourceId && !entry.repoId)) {
      throw new Error('Use Project Settings to remove a resource added directly from disk.')
    }
    const next = resources.filter((entry) => entry.id !== change.resourceId)
    if (next.length === resources.length) {
      throw new Error('Project resource not found.')
    }
    return projectMembershipUpdate(project, host, next)
  }
  if (!candidate || (host?.id === candidate.id && isFolderRepo(candidate))) {
    throw new Error('Choose a registered repository or folder on this host.')
  }
  const added = registeredProjectResource(candidate, project.isStandalone)
  if (
    resources.length >= 128 ||
    resources.some(
      (entry) =>
        entry.id === added.id ||
        entry.repoId === candidate.id ||
        entry.sourcePath === candidate.path
    )
  ) {
    throw new Error('Project resources are full or already include this resource.')
  }
  return projectMembershipUpdate(project, host, [...resources, added])
}
