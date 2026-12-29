import type { Project } from '#shared/project/project-types'
import type { Repo } from '#shared/repository/repo-types'
import { isFolderRepo } from '#shared/repository/repo-kind'
import type { Translate } from '@/i18n/use-translate'

export function hasCodeCommitRepositories(repo: Repo, project?: Project | null) {
  return (
    !isFolderRepo(repo) ||
    Boolean(project?.members?.some((member) => member.kind === 'git' && member.repoId))
  )
}

export function codeCommitEntry(repo: Repo, t: Translate) {
  return {
    title: t('codeCommit.title', 'AWS CodeCommit'),
    description: t(
      'codeCommit.description',
      'Use these settings for CodeCommit pull requests in this repository. Leave either field blank to use origin, then the runtime environment and AWS CLI defaults.'
    ),
    keywords: [
      repo.displayName,
      t('codeCommit.profile', 'AWS Profile'),
      t('codeCommit.region', 'AWS Region')
    ]
  }
}
