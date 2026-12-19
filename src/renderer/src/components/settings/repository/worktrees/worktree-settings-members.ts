import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { Project, ProjectMember } from '../../../../../../shared/project/project-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { projectResources } from '../../../../../../shared/workspace/workspace'

export function worktreeSettingsMembers(repo: Repo, project?: Project | null): ProjectMember[] {
  if (
    !project?.members?.length ||
    repo.connectionId ||
    getRepoExecutionHostId(repo).startsWith('ssh:')
  ) {
    return []
  }
  const resources = projectResources(project, repo)
  if (
    !isFolderRepo(repo) &&
    !project.isStandalone &&
    project.config?.workspaceMode !== 'managed' &&
    resources.length <= 1
  ) {
    return []
  }
  return resources.filter((member) => member.kind === 'git')
}
