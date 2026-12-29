import { isAbsolute, join } from 'node:path'
import { parse } from 'smol-toml'
import { CodexProviderError } from '#shared/agent-accounts/codex/codex-provider-errors'
import type { CodexProvider } from '#shared/agent-accounts/codex/codex-providers'
import { hasOnlyKeys } from '#shared/agent-status/contracts/agent-status-record-keys'
import { isPlainRecord as isRecord } from '#shared/validation/plain-record'
import { getSharedManagedScriptPath } from '../../agent-hooks/installation/scripts/managed-hook-script-path'
import { getCodexManagedScriptFileName } from '../hooks/definitions/codex-hook-identity'
import { buildCodexHookCommand } from '../hooks/definitions/codex-hook-command-form'
import {
  upsertTableSettingsInContent,
  upsertTopLevelSettingsInContent
} from '../configuration/settings/codex-config-settings-upsert'
import { publishPrivateConfig } from '../../mcp-servers/agent-configs/private-config-publication'
import { runExclusivelyForCodexTrustConfig } from '../trust/toml/codex-trust-config-mutation-queue'
import {
  ensureProviderDirectory,
  readProviderFile
} from '../../codex-provider-access/codex-provider-paths'
import { prepareProviderSharing } from './codex-provider-sharing'
import { hasExternalProviderSettings, providerWorkspaceArgs } from './codex-provider-workspace'
import { CODEX_PROVIDER_KEY_ENV } from '../../codex-provider-access/codex-provider-forward'

const isolatedFeatures = new Map([
  ['daemon_auto_start', 'false'],
  ['api_key_model_discovery', 'false'],
  ['external_agent_memory_import', 'false'],
  ['skill_mcp_dependency_install', 'false'],
  ['apps', 'false'],
  ['plugins', 'false'],
  ['enable_request_compression', 'false'],
  ['shell_snapshot', 'false']
])

function checkConfig(raw: string): void {
  try {
    const config = parse(raw)
    if (
      !config.mcp_servers &&
      !hasExternalProviderSettings(config) &&
      (!config.hooks ||
        (isRecord(config.hooks) && Object.keys(config.hooks).every((key) => key === 'state')))
    ) {
      return
    }
  } catch {
    // Parser diagnostics contain the source text.
  }
  throw new CodexProviderError('unsafeConfig')
}

function managedHookGroup(group: unknown, command: string): boolean {
  if (
    !isRecord(group) ||
    !hasOnlyKeys(group, ['hooks'], ['matcher']) ||
    !Array.isArray(group.hooks)
  ) {
    return false
  }
  return group.hooks.every(
    (hook) =>
      isRecord(hook) &&
      hasOnlyKeys(hook, ['type', 'command'], ['timeout', 'async', 'statusMessage']) &&
      hook.type === 'command' &&
      hook.command === command
  )
}

async function checkHooks(home: string): Promise<void> {
  const file = await readProviderFile(join(home, 'hooks.json'), 1024 * 1024)
  if (file === null) {
    return
  }
  const command = buildCodexHookCommand(getSharedManagedScriptPath(getCodexManagedScriptFileName()))
  try {
    const contents: unknown = JSON.parse(file.toString('utf8'))
    if (
      isRecord(contents) &&
      hasOnlyKeys(contents, [], ['hooks']) &&
      (contents.hooks === undefined ||
        (isRecord(contents.hooks) &&
          Object.values(contents.hooks).every(
            (groups) =>
              Array.isArray(groups) && groups.every((group) => managedHookGroup(group, command))
          )))
    ) {
      return
    }
  } catch {
    // Never surface a hook command in a provider error.
  }
  throw new CodexProviderError('unsafeConfig')
}

async function providerConfig(
  home: string,
  provider: CodexProvider,
  url: string,
  workspace?: string
) {
  const name = `orcax_${provider.id}`
  const options = [
    `name=${JSON.stringify(provider.name)}`,
    `base_url=${JSON.stringify(url)}`,
    `env_key=${JSON.stringify(CODEX_PROVIDER_KEY_ENV)}`,
    'wire_api="responses"',
    'requires_openai_auth=false',
    'supports_websockets=false'
  ]
  const excluded = ['ORCAX_CODEX_PROVIDER_*', 'OPENAI_*', 'CHATGPT_*', 'CODEX_API_KEY']
  if (provider.apiKeyEnv) {
    excluded.push(provider.apiKeyEnv)
  }
  const settings = new Map([
    ['model_provider', JSON.stringify(name)],
    ['model_providers', `{${name}={${options.join(',')}}}`],
    ['cli_auth_credentials_store', '"file"'],
    ['forced_login_method', '"api"'],
    ['allow_login_shell', 'false'],
    ['sqlite_home', JSON.stringify(home)],
    ['shell_environment_policy', `{exclude=${JSON.stringify(excluded)}}`]
  ])
  const overrides = [
    ...settings,
    ...[...isolatedFeatures].map(([key, value]) => [`features.${key}`, value])
  ]
  const project = await providerWorkspaceArgs(workspace, name)
  const args = [...overrides.flatMap(([key, value]) => ['-c', `${key}=${value}`]), ...project.args]
  settings.set('model', JSON.stringify(provider.model))
  settings.set('check_for_update_on_startup', 'false')
  return { settings, args, reservedMcpNames: project.reservedMcpNames }
}

export async function prepareProviderHome(
  provider: CodexProvider,
  url: string,
  workspace?: string
) {
  const home = await ensureProviderDirectory(provider.id, 'home')
  const path = join(home, 'config.toml')
  return runExclusivelyForCodexTrustConfig(path, async () => {
    await checkHooks(home)
    const { settings, args, reservedMcpNames } = await providerConfig(
      home,
      provider,
      url,
      workspace
    )
    const previous = (await readProviderFile(path, 2 * 1024 * 1024))?.toString('utf8') ?? null
    const content = upsertTopLevelSettingsInContent(previous ?? '', settings)
    const next = upsertTableSettingsInContent(content, 'features', isolatedFeatures)
    checkConfig(next)
    if (next !== previous && !(await publishPrivateConfig(path, previous, next))) {
      throw new CodexProviderError('configChanged')
    }
    const userHome = await prepareProviderSharing(home, provider)
    return { home, userHome, args, reservedMcpNames }
  })
}

export async function prepareCodexProviderIntegrations(
  id: string,
  options: { hooksEnabled?: () => boolean; trustedWorkspace?: string }
): Promise<void> {
  const home = await ensureProviderDirectory(id, 'home')
  await checkHooks(home)
  if (options.hooksEnabled) {
    const { reconcileCodexAccountHomeHook } =
      await import('../hooks/reconciliation/codex-account-home-hook')
    await reconcileCodexAccountHomeHook(home, options.hooksEnabled, true)
  }
  if (options.trustedWorkspace !== undefined) {
    if (!isAbsolute(options.trustedWorkspace)) {
      throw new CodexProviderError('invalidWorkspace')
    }
    const { markCodexProjectTrusted } = await import('../../agent-launch/trust/agent-trust-presets')
    await markCodexProjectTrusted(options.trustedWorkspace, [join(home, 'config.toml')])
  }
}
