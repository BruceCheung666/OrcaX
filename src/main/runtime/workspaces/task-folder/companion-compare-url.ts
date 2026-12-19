import {
  applyCodeCommitSettings,
  type CodeCommitSettings
} from '../../../../shared/git/remotes/codecommit-settings'
import { parseCodeCommitRemote } from '../../../../shared/git/remotes/codecommit-remote'
import { codeCommitConsoleUrl } from '../../../../shared/source-control/hosted-review/codecommit-console'
import { normalizeHostedReviewBaseRef } from '../../../../shared/source-control/hosted-review/hosted-review-refs'
import {
  resolveRemoteHeadBranchViaExec,
  type GitExec
} from '../../../../shared/git/refs/git-default-base-ref'
import { isSafeGitRefName } from '../../../../shared/git/status/git-status-upstream-ref'
import { normalizeForgeWebHost } from '../../../../shared/git/remotes/git-remote-host-alias'
import { parseAzureDevOpsRepoRef } from '../../../azure-devops/repository-ref'

function normalizeRepoPath(rawPath: string): string {
  return rawPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
}

export async function companionCompareUrl(
  remoteUrl: string,
  branch: string,
  remote: string,
  git: GitExec,
  cwd: string,
  baseRef?: string | null,
  settings?: CodeCommitSettings
): Promise<string | null> {
  const ref = parseCodeCommitRemote(remoteUrl)
  if (!ref) {
    return buildWebComparePrUrl(remoteUrl, branch)
  }
  const repository = applyCodeCommitSettings(ref, settings)
  const target = repository.region
    ? repository
    : await import('../../../codecommit/codecommit-cli')
        .then(({ withCodeCommitRegion }) => withCodeCommitRegion({ ...repository, cwd }))
        .catch(() => repository)
  const preferred = baseRef && normalizeHostedReviewBaseRef(baseRef)
  const destination =
    preferred && isSafeGitRefName(`refs/heads/${preferred}`) && preferred !== branch
      ? preferred
      : await resolveRemoteHeadBranchViaExec(git, remote)
  return codeCommitConsoleUrl(target, { source: branch, destination: destination ?? undefined })
}

export function buildComparePrUrl(remoteUrl: string, branch: string): string | null {
  const codeCommit = parseCodeCommitRemote(remoteUrl)
  if (codeCommit) {
    return codeCommitConsoleUrl(codeCommit, { source: branch })
  }
  return buildWebComparePrUrl(remoteUrl, branch)
}

function buildWebComparePrUrl(remoteUrl: string, branch: string): string | null {
  const trimmed = remoteUrl.trim().replace(/^git\+/i, '')
  let protocol: 'http:' | 'https:' = 'https:'
  let host: string | undefined
  let repoPath: string | undefined

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        protocol = parsed.protocol
        // Use parsed.host (never userinfo) so embedded HTTPS credentials never leak into browser URLs.
        host = parsed.host.toLowerCase()
      } else if (parsed.protocol === 'ssh:' || parsed.protocol === 'git:') {
        host = normalizeForgeWebHost(parsed.hostname)
      } else {
        return null
      }
      repoPath = normalizeRepoPath(parsed.pathname)
    } catch {
      return null
    }
  } else {
    // Reject `@`, `?`, `#`, `\` inside host/path so malformed SCP remotes cannot inject userinfo or queries.
    const sshMatch = /^[^@/\s]+@(\[[^\]]+\]|[^:@/?#\\\s]+):([^?#\\\s]+)$/.exec(trimmed)
    host = sshMatch?.[1] ? normalizeForgeWebHost(sshMatch[1]) : undefined
    repoPath = sshMatch?.[2] ? normalizeRepoPath(sshMatch[2]) : undefined
  }
  if (!host || !repoPath) {
    return null
  }
  const encodedBranch = encodeURIComponent(branch)
  let candidate: string
  if (host.includes('gitlab')) {
    candidate = `${protocol}//${host}/${repoPath}/-/merge_requests/new?merge_request[source_branch]=${encodedBranch}`
  } else if (host.includes('bitbucket')) {
    candidate = `${protocol}//${host}/${repoPath}/pull-requests/new?source=${encodedBranch}`
  } else {
    // Why: Azure has no /compare/ page and ssh.dev.azure.com serves no web pages; it follows GitLab and Bitbucket because `_git` can appear in their paths.
    const azureWebBaseUrl = parseAzureDevOpsRepoRef(trimmed)?.webBaseUrl
    candidate = azureWebBaseUrl
      ? `${azureWebBaseUrl}/pullrequestcreate?sourceRef=${encodedBranch}`
      : `${protocol}//${host}/${repoPath}/compare/${encodedBranch}?expand=1`
  }
  try {
    const validated = new URL(candidate)
    if (
      (validated.protocol !== 'https:' && validated.protocol !== 'http:') ||
      validated.username ||
      validated.password
    ) {
      return null
    }
    return validated.toString()
  } catch {
    return null
  }
}
