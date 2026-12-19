import {
  codeCommitRepoName,
  isCodeCommitRegion,
  type CodeCommitRemote
} from '../../git/remotes/codecommit-endpoint'

function consoleDomain(region?: string): string {
  return region?.startsWith('cn-')
    ? 'console.amazonaws.cn'
    : region?.startsWith('us-gov-')
      ? 'console.amazonaws-us-gov.com'
      : 'console.aws.amazon.com'
}

export function parseCodeCommitPullRequestUrl(value: string) {
  try {
    const url = new URL(value)
    const host =
      /^(?:([a-z0-9-]+)\.)?(console\.(?:aws\.amazon\.com|amazonaws\.cn|amazonaws-us-gov\.com))$/.exec(
        url.hostname
      )
    const route =
      /^\/codesuite\/codecommit\/repositories\/([\w.-]+)\/pull-requests\/([1-9]\d*)(?:\/.*)?$/.exec(
        url.pathname
      )
    if (!host || !route || url.username || url.password || url.port || url.protocol !== 'https:') {
      return null
    }
    const region = host[1] || url.searchParams.get('region')
    const number = Number(route[2])
    if (
      !region ||
      !isCodeCommitRegion(region) ||
      consoleDomain(region) !== host[2] ||
      url.searchParams.getAll('region').some((query) => query !== region) ||
      codeCommitRepoName(route[1]) !== route[1] ||
      !Number.isSafeInteger(number)
    ) {
      return null
    }
    return { region, repositoryName: route[1], number }
  } catch {
    return null
  }
}

export function codeCommitConsoleUrl(
  { region, repositoryName }: CodeCommitRemote,
  action?: { number: number } | { source: string; destination?: string }
): string {
  const domain = consoleDomain(region)
  const host = region ? `${region}.${domain}` : domain
  const repo = `https://${host}/codesuite/codecommit/repositories/${encodeURIComponent(repositoryName)}`
  const suffix = region ? `?region=${region}` : ''
  if (!action) {
    return `${repo}/browse${suffix}`
  }
  const base = `${repo}/pull-requests`
  if ('number' in action) {
    return `${base}/${action.number}${suffix}`
  }
  const destination = action.destination
  if (!destination || destination === action.source) {
    return `${base}/new${suffix}`
  }
  return `${base}/new/refs/heads/${encodeURIComponent(destination)}/.../refs/heads/${encodeURIComponent(action.source)}${suffix}`
}
