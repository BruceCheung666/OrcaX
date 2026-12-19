import repository from './release-target.json'

export const MAIN_RELEASE_REPO = `${repository.owner}/${repository.repo}`
export const REPOSITORY_URL = `https://github.com/${MAIN_RELEASE_REPO}`
export const RELEASES_URL = `${REPOSITORY_URL}/releases`
export const ISSUES_URL = `${REPOSITORY_URL}/issues`
export const REPOSITORY_API_URL = `https://api.github.com/repos/${MAIN_RELEASE_REPO}`
export const RELEASES_API_URL = `${REPOSITORY_API_URL}/releases`

export function getReleaseDownloadUrl(tag: string): string {
  return `${RELEASES_URL}/download/${encodeURIComponent(tag)}`
}

export function getReleaseTagUrl(tag: string): string {
  return `${RELEASES_URL}/tag/${encodeURIComponent(tag)}`
}
