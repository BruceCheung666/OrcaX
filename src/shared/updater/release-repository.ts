import repository from './release-target.json'

export const LEGACY_RELEASE_TAG = repository.legacyReleaseTag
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

export function isManualInstallManifest(manifest: unknown): boolean {
  if (!manifest || typeof manifest !== 'object' || !('vendor' in manifest)) {
    return false
  }
  const { vendor } = manifest
  return (
    !!vendor &&
    typeof vendor === 'object' &&
    'manualInstall' in vendor &&
    vendor.manualInstall === true
  )
}

/** Electron resolves manifest paths against the feed, including absolute URLs. */
export function isReleaseAssetPath(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) {
    return false
  }
  const base = `${RELEASES_URL}/download/`
  try {
    const url = new URL(value, `${base}current/`)
    return url.href.toLowerCase().startsWith(base.toLowerCase())
  } catch {
    return false
  }
}

export function hasOnlyReleaseAssets(manifest: {
  files?: { url: string }[]
  path?: string
  packages?: Record<string, { path: string }> | null
}): boolean {
  return (
    (!manifest.path || isReleaseAssetPath(manifest.path)) &&
    (manifest.files === undefined ||
      (Array.isArray(manifest.files) &&
        manifest.files.every((file) => isReleaseAssetPath(file?.url)))) &&
    Object.values(manifest.packages ?? {}).every((file) => isReleaseAssetPath(file?.path))
  )
}

/** GitHub repository names are case-insensitive, tags are not. */
export function releaseTagFromUrl(url: string): string | null {
  const prefix = `${RELEASES_URL}/tag/`
  if (url.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) {
    return null
  }
  try {
    const tag = decodeURIComponent(url.slice(prefix.length))
    return tag && !/[/?#\\]/.test(tag) ? tag : null
  } catch {
    return null
  }
}
