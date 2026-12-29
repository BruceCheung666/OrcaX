import type { PluginCatalogRelease } from '../catalog/plugin-catalog-release'
import { satisfiesOrcaEngineRange } from './plugin-manifest-engine-range'

/** Newest manifest format this build reads. */
export const PLUGIN_MANIFEST_VERSION_CURRENT = 2

export function pluginEngineCompatibilityError(range: string, hostVersion: string): string | null {
  return satisfiesOrcaEngineRange(hostVersion, range)
    ? null
    : `requires plugin engine ${range} (this host supports ${hostVersion})`
}

/** Lenient pre-read of a manifest the strict schema rejected. A plugin built for a newer Orca
 *  fails on fields this build has never heard of; naming the version gap is the useful fix. */
export function pluginManifestCompatibilityError(raw: unknown, hostVersion: string): string | null {
  if (typeof raw !== 'object' || raw === null) {
    return null
  }
  const engines = 'engines' in raw ? raw.engines : undefined
  const range =
    typeof engines === 'object' && engines !== null && 'orca' in engines ? engines.orca : undefined
  // Why only the leading floor: a later range grammar (`>=1.6.0 <2`) must still name the gap here.
  const floor = typeof range === 'string' ? /^\s*(>=\d+\.\d+\.\d+)/.exec(range)?.[1] : undefined
  if (floor) {
    const error = pluginEngineCompatibilityError(floor, hostVersion)
    if (error) {
      return error
    }
  }
  const version = 'manifestVersion' in raw ? raw.manifestVersion : undefined
  if (
    typeof version === 'number' &&
    Number.isInteger(version) &&
    version > PLUGIN_MANIFEST_VERSION_CURRENT
  ) {
    return `requires manifest format ${version} (this host supports up to ${PLUGIN_MANIFEST_VERSION_CURRENT})`
  }
  return null
}

/** Why before any download: a release for a newer Orca stays listed, but fetching bytes this
 *  build will refuse only delays the real answer. */
export function pluginCatalogReleaseCompatibilityError(
  release: PluginCatalogRelease,
  hostVersion: string
): string | null {
  return pluginEngineCompatibilityError(`>=${release.minimumOrca}`, hostVersion)
}
