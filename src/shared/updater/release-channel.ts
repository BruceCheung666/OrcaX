import { compareAppVersions, isValidAppVersion } from '../app-lifecycle/identity/app-version'
import { getReleaseTagUrl, LEGACY_RELEASE_TAG, RELEASES_URL } from './release-repository'

export { MAIN_RELEASE_REPO } from './release-repository'

export type ReleaseChannel = 'stable' | 'rc' | 'hourly' | 'adhoc'

export const RELEASE_CHANNELS: readonly ReleaseChannel[] = ['stable', 'rc', 'hourly', 'adhoc']

export const RELEASE_CHANNEL_LABELS: Readonly<Record<ReleaseChannel, string>> = {
  stable: 'Stable',
  rc: 'RC',
  hourly: 'Hourly',
  adhoc: 'Adhoc'
}

const DEV_RELEASE_CHANNELS = ['hourly', 'adhoc'] as const

export type DevReleaseChannel = (typeof DEV_RELEASE_CHANNELS)[number]

export function isReleaseChannel(value: unknown): value is ReleaseChannel {
  return RELEASE_CHANNELS.some((channel) => channel === value)
}

/** Dev builds use different manifests and signing rules even when hosted alongside stable releases. */
export function isDevReleaseChannel(channel: ReleaseChannel): channel is DevReleaseChannel {
  return DEV_RELEASE_CHANNELS.some((devChannel) => devChannel === channel)
}

/** Dev workflows publish macOS, Windows x64, and Linux. */
const DEV_CHANNEL_PLATFORMS: Readonly<Record<DevReleaseChannel, readonly NodeJS.Platform[]>> = {
  hourly: ['darwin', 'win32', 'linux'],
  adhoc: ['darwin', 'win32', 'linux']
}

/** Shared availability copy must stay aligned with the platform table. */
export const DEV_CHANNEL_PLATFORM_LABEL = 'macOS, Windows, and Linux'

/** Bridge update channels for signed Windows stable/RC builds; pre-bridge clients keep `latest*.yml`. */
export const WINDOWS_X64_UPDATE_CHANNEL = 'stable'
export const WINDOWS_ARM64_UPDATE_CHANNEL = 'stable-arm64'
export const LEGACY_WINDOWS_X64_UPDATE_CHANNEL = 'latest'
export const LEGACY_WINDOWS_ARM64_UPDATE_CHANNEL = 'latest-arm64'

function isWindowsArm64Build(platform: NodeJS.Platform, arch: string | undefined): boolean {
  return platform === 'win32' && arch === 'arm64'
}

/** Share platform gating across picker and update checks. */
export function isChannelSupportedOnPlatform(
  channel: ReleaseChannel,
  platform: NodeJS.Platform,
  arch?: string
): boolean {
  if (!isDevReleaseChannel(channel)) {
    return true
  }
  // Dev workflows build Windows x64 only.
  if (isWindowsArm64Build(platform, arch)) {
    return false
  }
  return DEV_CHANNEL_PLATFORMS[channel].includes(platform)
}

/** Windows signed apps reject unsigned dev installers using installed publisherName; future builds cannot fix that baked-in policy.
 * Dev apps omit the name and can switch out freely; only entry from signed builds needs manual install. Unknown running versions
 * conservatively assume signed. Signing approval takes hours and cannot fit dev cadence. */
export function requiresManualDevChannelInstall(options: {
  platform: NodeJS.Platform
  runningChannel: ReleaseChannel | null
  targetChannel: ReleaseChannel
}): boolean {
  const { platform, runningChannel, targetChannel } = options
  if (platform !== 'win32' || !isDevReleaseChannel(targetChannel)) {
    return false
  }
  return runningChannel === null || !isDevReleaseChannel(runningChannel)
}

export function normalizeTagToVersion(tag: string): string {
  return tag.replace(/^v/i, '')
}

/** Timestamp versions prevent electron-updater treating successive builds as identical (1.4.160-hourly.202607281400). */
const HOURLY_VERSION = /^\d+\.\d+\.\d+-hourly\.(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/

/** Use second-resolution adhoc stamps: concurrent branch dispatches lack hourly serialization and can collide within a minute. */
const ADHOC_VERSION = /^\d+\.\d+\.\d+-adhoc\.(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/

/** Anchor the whole version so garbage prefixes cannot parse as valid build stamps. */
function parseStampedVersion(version: string, pattern: RegExp): Date | null {
  const match = normalizeTagToVersion(version).match(pattern)
  if (!match) {
    return null
  }
  const [year, month, day, hour, minute, second = 0] = match.slice(1).map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  // Round-trip components because Date.UTC normalizes impossible dates (February 30→March 2).
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day ||
    parsed.getUTCHours() !== hour ||
    parsed.getUTCMinutes() !== minute ||
    parsed.getUTCSeconds() !== second
  ) {
    return null
  }
  return parsed
}

export function isHourlyVersion(version: string): boolean {
  return HOURLY_VERSION.test(normalizeTagToVersion(version))
}

export function isAdhocVersion(version: string): boolean {
  return ADHOC_VERSION.test(normalizeTagToVersion(version))
}

export function parseHourlyVersionStamp(version: string): Date | null {
  return parseStampedVersion(version, HOURLY_VERSION)
}

export function parseAdhocVersionStamp(version: string): Date | null {
  return parseStampedVersion(version, ADHOC_VERSION)
}

/** Read any dev build timestamp so picker rows need no per-channel branching. */
export function parseDevBuildStamp(version: string): Date | null {
  return parseHourlyVersionStamp(version) ?? parseAdhocVersionStamp(version)
}

export function getVersionChannel(version: string): ReleaseChannel | null {
  const normalized = normalizeTagToVersion(version)
  if (!isValidAppVersion(normalized)) {
    return null
  }
  if (isHourlyVersion(normalized)) {
    return 'hourly'
  }
  if (isAdhocVersion(normalized)) {
    return 'adhoc'
  }
  // Why the dev channels are tested first: they are prereleases too, so this
  // catch-all would otherwise file every one of them under rc.
  return normalized.includes('-') ? 'rc' : 'stable'
}

// The last pre-reset tag is a valid installed version, but never an update candidate.
export function isLegacyRelease(version: string): boolean {
  return `v${normalizeTagToVersion(version)}` === LEGACY_RELEASE_TAG
}

export function getReleaseCandidateChannel(version: string): ReleaseChannel | null {
  return isLegacyRelease(version) ? null : getVersionChannel(version)
}

export function getReleaseNotesUrlForVersion(version: string | null): string {
  return version ? getReleaseTagUrl(`v${normalizeTagToVersion(version)}`) : RELEASES_URL
}

/** Require each platform’s updater manifest: missing/in-progress platform legs must not offer picker entries whose downloads 404. */
const PLATFORM_UPDATE_MANIFESTS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: ['latest-mac.yml'],
  win32: [`${WINDOWS_X64_UPDATE_CHANNEL}.yml`, `${WINDOWS_ARM64_UPDATE_CHANNEL}.yml`],
  // Both, because one release carries x64 and arm64 and either makes it installable.
  linux: ['latest-linux.yml', 'latest-linux-arm64.yml']
}

export function getUpdateManifestNamesForPlatform(
  platform: NodeJS.Platform,
  arch?: string,
  channel?: ReleaseChannel
): readonly string[] {
  if (platform === 'win32') {
    // Unsigned dev channels remain on latest.yml.
    if (channel && isDevReleaseChannel(channel)) {
      return [`${LEGACY_WINDOWS_X64_UPDATE_CHANNEL}.yml`]
    }
    if (isWindowsArm64Build(platform, arch)) {
      return [`${WINDOWS_ARM64_UPDATE_CHANNEL}.yml`]
    }
    if (arch) {
      return [`${WINDOWS_X64_UPDATE_CHANNEL}.yml`]
    }
    return PLATFORM_UPDATE_MANIFESTS.win32 ?? []
  }
  if (platform === 'linux' && arch) {
    return [arch === 'x64' ? 'latest-linux.yml' : `latest-linux-${arch}.yml`]
  }
  return PLATFORM_UPDATE_MANIFESTS[platform] ?? []
}

/** True when the release carries an artifact this platform's updater can install.
 *  Windows stable and RC releases accept legacy `latest*.yml` alongside `stable*.yml` so compatible
 *  pre-bridge historical builds remain selectable in the release picker (pinned switching falls back
 *  to `latest*.yml` only when `stable*.yml` is 404). */
export function hasInstallableArtifactForPlatform(
  platform: NodeJS.Platform,
  assetNames: readonly string[],
  arch?: string,
  channel?: ReleaseChannel
): boolean {
  const manifests = [...getUpdateManifestNamesForPlatform(platform, arch, channel)]
  if (platform === 'win32' && !(channel && isDevReleaseChannel(channel))) {
    if (isWindowsArm64Build(platform, arch)) {
      manifests.push(`${LEGACY_WINDOWS_ARM64_UPDATE_CHANNEL}.yml`)
    } else if (arch) {
      manifests.push(`${LEGACY_WINDOWS_X64_UPDATE_CHANNEL}.yml`)
    } else {
      manifests.push(
        `${LEGACY_WINDOWS_X64_UPDATE_CHANNEL}.yml`,
        `${LEGACY_WINDOWS_ARM64_UPDATE_CHANNEL}.yml`
      )
    }
  }
  // Unknown platforms should fail with a download explanation rather than an empty picker.
  if (manifests.length === 0) {
    return true
  }
  return manifests.some((manifest) => assetNames.includes(manifest))
}

/** Match electron-builder’s runnable installer names for manual bootstrap when in-app switching cannot work. */
const PLATFORM_INSTALLER_PATTERNS: Partial<Record<NodeJS.Platform, RegExp>> = {
  darwin: /\.dmg$/i,
  win32: /windows-setup\.exe$/i,
  linux: /\.AppImage$/i
}

/** Kept off the x64 `windows-setup.exe` suffix so shipped x64 pickers never match it. */
const WINDOWS_ARM64_INSTALLER_PATTERN = /windows-setup-arm64\.exe$/i
const LINUX_ARM64_INSTALLER_PATTERN = /linux-arm64\.AppImage$/i
const LINUX_X64_INSTALLER_PATTERN = /linux\.AppImage$/i

export function findInstallerAssetName(
  platform: NodeJS.Platform,
  assetNames: readonly string[],
  arch?: string
): string | null {
  const pattern = isWindowsArm64Build(platform, arch)
    ? WINDOWS_ARM64_INSTALLER_PATTERN
    : platform === 'linux' && arch === 'arm64'
      ? LINUX_ARM64_INSTALLER_PATTERN
      : platform === 'linux' && arch === 'x64'
        ? LINUX_X64_INSTALLER_PATTERN
        : PLATFORM_INSTALLER_PATTERNS[platform]
  if (!pattern) {
    return null
  }
  return assetNames.find((name) => pattern.test(name)) ?? null
}

export type ReleaseBuild = {
  tag: string
  version: string
  channel: ReleaseChannel
  /** Null for missing/tag-repeated titles so the picker distinguishes workflow names from unnamed builds. */
  name: string | null
  publishedAt: string | null
  releaseUrl: string
  /** Platform installer, null when unpublished; signed Windows builds use this to bootstrap unsigned dev channels. */
  installerUrl: string | null
}

/** Newest first, so the picker's first row is always the channel's current tip. */
export function sortReleaseBuildsNewestFirst(builds: ReleaseBuild[]): ReleaseBuild[] {
  return [...builds].sort((left, right) => {
    // Branches can predate current main’s base version; use dev build time rather than semver for picker recency.
    const leftStamp = parseDevBuildStamp(left.version)?.getTime() ?? null
    const rightStamp = parseDevBuildStamp(right.version)?.getTime() ?? null
    if (leftStamp !== null && rightStamp !== null && leftStamp !== rightStamp) {
      return rightStamp - leftStamp
    }

    if (isDevReleaseChannel(left.channel) && isDevReleaseChannel(right.channel)) {
      const leftPublished = left.publishedAt ? Date.parse(left.publishedAt) : Number.NaN
      const rightPublished = right.publishedAt ? Date.parse(right.publishedAt) : Number.NaN
      if (
        Number.isFinite(leftPublished) &&
        Number.isFinite(rightPublished) &&
        leftPublished !== rightPublished
      ) {
        return rightPublished - leftPublished
      }
    }

    return compareAppVersions(right.version, left.version)
  })
}
