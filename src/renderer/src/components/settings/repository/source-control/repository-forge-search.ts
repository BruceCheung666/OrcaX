import type { Project } from '../../../../../../shared/project/project-types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Translate } from '@/i18n/use-translate'
import { searchKeywordTranslator } from '../../search/settings-search-keywords'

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

export function githubEntry(repo: Repo, t: Translate) {
  const translateSearchKeyword = searchKeywordTranslator(t)
  return !isFolderRepo(repo)
    ? {
        title: t('auto.components.settings.repository.search.eefc3e51ef', 'GitHub account'),
        description: t(
          'auto.components.settings.repository.search.githubAccountDescription',
          'Bind a keyring gh login for this project’s GitHub API calls.'
        ),
        keywords: [
          repo.displayName,
          ...translateSearchKeyword(
            'auto.components.settings.repository.search.9dc60d7f6d',
            'github'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.repository.search.githubAccountKeyword',
            'github account'
          ),
          ...translateSearchKeyword(
            'auto.components.settings.repository.search.ghAccount',
            'gh account'
          ),
          ...translateSearchKeyword('auto.components.settings.repository.search.login', 'login'),
          ...translateSearchKeyword('auto.components.settings.repository.search.token', 'token')
        ]
      }
    : undefined
}
