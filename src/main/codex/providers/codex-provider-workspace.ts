import { realpath } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { parse } from 'smol-toml'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import { codexProjectConfigIsolationArgs } from '../structured/catalog/codex-project-config-isolation'
import { providerEntry, readProviderFile } from './codex-provider-paths'

async function workspaceLayers(workspace: string): Promise<string[]> {
  const cwd = await realpath(workspace)
  const layers = [cwd]
  let dir = cwd
  while (!(await providerEntry(join(dir, '.git')))) {
    const parent = dirname(dir)
    if (parent === dir) {
      // Without a repository marker Codex uses just the launch directory.
      return [cwd]
    }
    layers.push(parent)
    dir = parent
  }
  return layers
}

const externalSettings = [
  'notify',
  'profile',
  'profiles',
  'otel',
  'log_dir',
  'model_instructions_file',
  'experimental_instructions_file',
  'model_catalog_json',
  'project_root_markers'
]

export function hasExternalProviderSettings(config: Record<string, unknown>): boolean {
  return externalSettings.some((key) => Object.hasOwn(config, key))
}

async function readLayer(
  folder: string,
  provider: string,
  disabled: Map<string, 'url' | 'command'>
): Promise<boolean> {
  const dir = join(folder, '.codex')
  const entry = await providerEntry(dir)
  if (!entry) {
    return true
  }
  // A folder workspace may itself be the user's home. Never open personal credentials or hooks.
  if (
    !entry.isDirectory() ||
    normalizeRuntimePathForComparison(folder) ===
      normalizeRuntimePathForComparison(getAppEnvironment().getPath('home')) ||
    (await providerEntry(join(dir, 'hooks.json')))
  ) {
    return false
  }
  const file = await readProviderFile(join(dir, 'config.toml'), 2 * 1024 * 1024)
  if (!file) {
    return true
  }
  const config = parse(file.toString('utf8'))
  if (
    hasExternalProviderSettings(config) ||
    config.hooks ||
    (isRecord(config.model_providers) && Object.hasOwn(config.model_providers, provider)) ||
    (isRecord(config.shell_environment_policy) && config.shell_environment_policy.set)
  ) {
    return false
  }
  if (config.mcp_servers !== undefined) {
    if (!isRecord(config.mcp_servers)) {
      return false
    }
    for (const [name, server] of Object.entries(config.mcp_servers)) {
      if (!/^[a-z0-9_-]{1,100}$/i.test(name) || disabled.size >= 100 || !isRecord(server)) {
        return false
      }
      // Layers are read from the launch directory outwards. Keep the closest definition.
      if (!disabled.has(name)) {
        disabled.set(name, Object.hasOwn(server, 'url') ? 'url' : 'command')
      }
    }
  }
  return true
}

// Codex merges project tables by entry. An empty mcp_servers override alone leaves servers enabled.
export async function providerWorkspaceArgs(
  workspace: string | undefined,
  provider: string
): Promise<{ args: string[]; reservedMcpNames: ReadonlySet<string> | null }> {
  const disabled = new Map<string, 'url' | 'command'>()
  if (workspace !== undefined) {
    if (!isAbsolute(workspace) || workspace.includes('\0')) {
      throw new CodexProviderError('invalidWorkspace')
    }
    try {
      for (const folder of await workspaceLayers(workspace)) {
        if (!(await readLayer(folder, provider, disabled))) {
          // No safe list of project-owned names. Do not merge private MCP entries here.
          return {
            args: [
              '-c',
              'project_root_markers=[]',
              ...(await codexProjectConfigIsolationArgs(workspace))
            ],
            reservedMcpNames: null
          }
        }
      }
    } catch {
      // TOML errors may quote secrets. Do not launch with a partially discovered project layer.
      throw new CodexProviderError('unsafeConfig')
    }
  }
  // For an untrusted worktree Codex skips the project layer, then rejects a bare
  // enabled=false entry as missing a transport. Keep only its kind, never its destination.
  const entries = [...disabled].map(([name, kind]) => `${name}={${kind}="",enabled=false}`)
  return {
    args: ['-c', `mcp_servers={${entries.join(',')}}`],
    reservedMcpNames: new Set(disabled.keys())
  }
}
