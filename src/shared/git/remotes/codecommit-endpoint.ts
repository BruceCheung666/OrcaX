export type CodeCommitRemote = {
  repositoryName: string
  region?: string
  profile?: string
  fips?: boolean
}

export function isCodeCommitRegion(value: string): boolean {
  return /^[a-z]{2}(?:-[a-z]+)+-\d{1,2}$/.test(value) && value.length <= 40
}

export function codeCommitHostRegion(host: string): string | null {
  const match = /^git-codecommit(?:-fips)?\.([a-z0-9-]+)\.amazonaws\.com(\.cn)?$/.exec(host)
  const region = match?.[1]
  return region && isCodeCommitRegion(region) && region.startsWith('cn-') === Boolean(match[2])
    ? region
    : null
}

export function codeCommitRepoName(name: string): string | null {
  const normalized = name.replace(/\.git$/, '')
  return /^[\w.-]{1,100}$/.test(normalized) &&
    normalized !== '.' &&
    normalized !== '..' &&
    !normalized.endsWith('.git')
    ? normalized
    : null
}

export function parseCodeCommitHelper(value: string): CodeCommitRemote | null {
  const remote = value.trim()
  const helper =
    /^codecommit(?:::(?<region>[-a-z0-9]+))?:\/\/(?:(?<profile>[\w][\w.+-]{0,127})@)?(?<repo>[\w.-]+)\/?$/.exec(
      remote
    )?.groups
  if (helper) {
    const repositoryName = codeCommitRepoName(helper.repo)
    if (!repositoryName || (helper.region && !isCodeCommitRegion(helper.region))) {
      return null
    }
    return {
      repositoryName,
      ...(helper.region && { region: helper.region }),
      ...(helper.profile && { profile: helper.profile })
    }
  }

  return null
}
