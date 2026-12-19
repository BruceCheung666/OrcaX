import * as z from 'zod'
import {
  compareAppVersions,
  isValidAppVersion
} from '../../../src/shared/app-lifecycle/identity/app-version'
import {
  getReleaseDownloadUrl,
  getReleaseTagUrl,
  RELEASES_API_URL,
  REPOSITORY_API_URL
} from '../../../src/shared/updater/release-repository'
import type { AppUpdateCheckResult, AppUpdateSource } from './app-update-source'
import { isNewerReleaseVersion } from './app-update-source'

// Use tag refs: newest-first release/Atom windows can fill with desktop releases and hide mobile updates; Android releases all carry prerelease flag.
/** pub.cld.orcax releases: Google's Play-signed universal APK. */
export const ANDROID_RELEASE_TAG_PREFIX = 'android-v'
/** com.stably.orca.mobile releases, signed with the Expo debug key. */
export const RETIRED_ANDROID_RELEASE_TAG_PREFIX = 'mobile-android-v'
// Probe bounded older candidates: workflow tags before APK build, so failed build can leave unpublished tag.
const MAX_RELEASE_PROBES = 3

type Fetch = typeof fetch

const tagRefsSchema = z.array(z.looseObject({ ref: z.string() }))
const installableReleaseSchema = z.looseObject({
  draft: z.literal(false),
  tag_name: z.string(),
  assets: z.array(z.looseObject({ name: z.string() }))
})

export type InstallableRelease = {
  readonly version: string
  readonly pageUrl: string
  readonly apkUrl: string | null
}

/** Versions named by the tag refs GitHub returns for the prefix. */
export function parseTagVersions(refs: unknown, tagPrefix: string): string[] {
  const prefix = `refs/tags/${tagPrefix}`
  return tagRefsSchema
    .parse(refs)
    .filter(({ ref }) => ref.startsWith(prefix))
    .map(({ ref }) => ref.slice(prefix.length))
}

function installableRelease(
  version: string,
  tag: string,
  release: unknown
): InstallableRelease | null {
  const parsed = installableReleaseSchema.safeParse(release)
  if (!parsed.success || parsed.data.tag_name !== tag) {
    return null
  }
  const apk = parsed.data.assets.find((asset) => asset.name.endsWith('.apk'))
  return apk
    ? {
        version,
        pageUrl: getReleaseTagUrl(tag),
        apkUrl: `${getReleaseDownloadUrl(tag)}/${encodeURIComponent(apk.name)}`
      }
    : null
}

/** The newest published release under the tag prefix that carries an APK, or null. */
export async function findNewestInstallableRelease(
  fetchImpl: Fetch,
  tagPrefix: string,
  signal: AbortSignal,
  isCandidate: (version: string) => boolean = () => true
): Promise<InstallableRelease | null> {
  const refsReply = await fetchImpl(`${REPOSITORY_API_URL}/git/matching-refs/tags/${tagPrefix}`, {
    signal,
    redirect: 'error'
  })
  if (!refsReply.ok) {
    throw new Error(`tag refs HTTP ${refsReply.status}`)
  }
  const candidates = parseTagVersions(await refsReply.json(), tagPrefix)
    .filter(isValidAppVersion)
    .filter(isCandidate)
    .sort((left, right) => compareAppVersions(right, left))
    .slice(0, MAX_RELEASE_PROBES)
  for (const version of candidates) {
    const tag = `${tagPrefix}${version}`
    const releaseReply = await fetchImpl(`${RELEASES_API_URL}/tags/${encodeURIComponent(tag)}`, {
      signal,
      redirect: 'error'
    })
    if (releaseReply.status === 404) {
      continue
    }
    if (!releaseReply.ok) {
      throw new Error(`release HTTP ${releaseReply.status}`)
    }
    const release = installableRelease(version, tag, await releaseReply.json())
    if (release) {
      return release
    }
  }
  return null
}

export function createGithubReleaseUpdateSource(
  fetchImpl: Fetch,
  tagPrefix: string
): AppUpdateSource {
  return {
    async check(installedVersion, signal): Promise<AppUpdateCheckResult> {
      const release = await findNewestInstallableRelease(fetchImpl, tagPrefix, signal, (version) =>
        isNewerReleaseVersion(version, installedVersion)
      )
      return release
        ? { kind: 'available', version: release.version, url: release.pageUrl }
        : { kind: 'current' }
    }
  }
}
