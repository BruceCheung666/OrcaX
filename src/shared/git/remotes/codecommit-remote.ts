import {
  codeCommitHostRegion,
  codeCommitRepoName,
  parseCodeCommitHelper,
  type CodeCommitRemote
} from './codecommit-endpoint'

export function parseCodeCommitRemote(value: string): CodeCommitRemote | null {
  const remote = value.trim()
  if (remote.startsWith('codecommit:')) {
    return parseCodeCommitHelper(remote)
  }

  // Match the full Git endpoint. A proxy host or a path containing ".." must never select AWS.
  const match =
    /^(?:git\+)?(?:ssh|https):\/\/(?:[^/?#\\@\s]+@)?([^/:?#\\@\s]+)(?::(?:22|443))?\/v1\/repos\/([\w.-]+)\/?$/i.exec(
      remote
    ) ?? /^(?:[^:/?#\\@\s]+@)?([^:/?#\\@\s]+):\/?v1\/repos\/([\w.-]+)\/?$/.exec(remote)
  if (!match) {
    return null
  }
  const host = match[1].toLowerCase()
  const region = codeCommitHostRegion(host)
  const repositoryName = codeCommitRepoName(match[2])
  return region && repositoryName
    ? { repositoryName, region, ...(host.startsWith('git-codecommit-fips.') && { fips: true }) }
    : null
}
