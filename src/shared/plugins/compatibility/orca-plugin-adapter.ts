import {
  parseHostPluginManifest,
  parsePluginManifest,
  type PluginManifest,
  type PluginManifestParseResult
} from '../manifest/plugin-manifest'
import {
  pluginManifestCompatibilityError,
  pluginEngineCompatibilityError
} from '../manifest/plugin-manifest-compatibility'
import { ORCA_PLUGIN_COMPATIBILITY_VERSION } from './orca-plugin-sdk'

type OrcaManifestResult =
  | PluginManifestParseResult
  | { ok: false; error: string; manifest: PluginManifest }

export function readOrcaPluginManifest(
  raw: unknown,
  mode: 'authoring' | 'installed',
  hostVersion = ORCA_PLUGIN_COMPATIBILITY_VERSION
): OrcaManifestResult {
  const parsed = mode === 'authoring' ? parsePluginManifest(raw) : parseHostPluginManifest(raw)
  if (!parsed.ok) {
    const incompatible = pluginManifestCompatibilityError(raw, hostVersion)
    return { ok: false, error: incompatible ?? `invalid manifest: ${parsed.error}` }
  }
  const error = pluginEngineCompatibilityError(parsed.manifest.engines.orca, hostVersion)
  // Discovery still needs the identity of an incompatible install for updates and removal.
  return error ? { ok: false, error, manifest: parsed.manifest } : parsed
}
