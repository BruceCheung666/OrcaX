import { getWorktreeNameGitPlatform } from '../../../workspaces/paths/worktree-name-sanitization'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '#shared/execution-host/execution-host'
import { projectResources } from '#shared/project/project-resources'
import type { WorkspaceNamePreview } from '#shared/workspace/workspace'
import { computeValidatedBranchName } from '../../../workspaces/creation/worktree-branch-name'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import {
  defaultWorkspaceNames,
  directoryReservations,
  managedWorkspaceRoot,
  resolveManagedDirectory,
  resolveProjectDirectory
} from './managed-workspace-directory'

type PreviewInput = { name: string; directory?: string } & (
  | { kind: 'project' }
  | { kind: 'workspace'; projectId: string; repoId: string }
)

export async function previewWorkspaceNames(
  store: RuntimeStore,
  input: PreviewInput
): Promise<WorkspaceNamePreview | null> {
  if (input.kind === 'project') {
    const { root, directory, taken } = await resolveProjectDirectory(
      store,
      input.name,
      input.directory,
      true
    )
    return { root, directory, taken }
  }
  const repos = new Map(
    store
      .getRepos()
      .filter((repo) => getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID)
      .map((repo) => [repo.id, repo])
  )
  const repo = repos.get(input.repoId)
  const project = store.getProjects?.().find((entry) => entry.id === input.projectId)
  if (
    !repo ||
    !project ||
    !store
      .getProjectHostSetups?.()
      .some(
        (setup) =>
          setup.projectId === project.id &&
          setup.repoId === repo.id &&
          setup.hostId === LOCAL_EXECUTION_HOST_ID
      )
  ) {
    throw new Error('The selected project is no longer available on this host.')
  }
  const settings = store.getSettings()
  const names = defaultWorkspaceNames(input.name, '')
  // A name with no usable characters falls back to the workspace ID at creation.
  if (!names.directory && !input.directory) {
    return null
  }
  const { root, directory, taken, suffix } = await resolveManagedDirectory({
    parent: managedWorkspaceRoot(repo, settings),
    preferred: names.directory,
    exact: input.directory,
    isReserved: directoryReservations(store, repo),
    preview: true
  })
  const result = { root, directory, taken }
  if (!names.branch) {
    return result
  }
  const branch = names.branch + suffix
  if (settings.branchPrefix !== 'git-username') {
    return {
      ...result,
      branch:
        settings.branchPrefix === 'custom'
          ? computeValidatedBranchName(
              branch,
              { branchPrefix: 'custom', branchPrefixCustom: settings.branchPrefixCustom },
              null,
              getWorktreeNameGitPlatform(repo.path, {})
            )
          : branch
    }
  }
  // Use the host's cached identities here so typing a name never triggers Git or provider probes.
  const git = projectResources(project, repo).filter((entry) => entry.kind === 'git')
  const memberBranches = git.flatMap((member) => {
    const username = member.repoId ? repos.get(member.repoId)?.gitUsername : undefined
    return username === undefined
      ? []
      : [
          {
            resourceId: member.id,
            branch: computeValidatedBranchName(
              branch,
              { branchPrefix: 'git-username' },
              username,
              getWorktreeNameGitPlatform(member.sourcePath ?? repo.path, {})
            )
          }
        ]
  })
  const first = memberBranches[0]?.branch
  const common =
    git.length === memberBranches.length && memberBranches.every((entry) => entry.branch === first)
  return { ...result, memberBranches, ...(common && first ? { branch: first } : {}) }
}
