import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stringify } from 'smol-toml'
import {
  MAX_CODEX_MODELS,
  validCodexModel,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import type {
  CodexProfileToolRequest,
  CodexProfileToolResult
} from '../../../shared/agent-accounts/codex/codex-profile-tools'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { assertCodexProfileCurrent, requireCodexProfile } from './codex-profile-home'
import { codexProfileSecret } from './codex-profile-launch'
import { CodexDirectoryError } from './codex-profile-file'
import { inspectLinkedCodexHome, linkedProfileMetadata } from './codex-linked-config'
import {
  assertIndependentCodexPath,
  checkLinkedCodexPath,
  codexDirectoryIdentity,
  directoryOverlaps,
  expandedCodexPath,
  readCodexLink,
  reserveCodexLink
} from './codex-linked-path'

type ProfileSettings = Partial<Pick<GlobalSettings, 'codexProfiles' | 'codexManagedAccounts'>>

const MAX_MODEL_BYTES = 256 * 1024

async function listModels(profile: CodexProfile, key: string): Promise<string[]> {
  const target = `${profile.baseUrl}/models`
  const response = await fetch(target, {
    method: 'GET',
    headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(8000)
  })
  if (
    !response.ok ||
    response.url !== target ||
    !response.body ||
    Number(response.headers.get('content-length')) > MAX_MODEL_BYTES
  ) {
    await response.body?.cancel()
    throw new CodexDirectoryError('models')
  }
  const reader = response.body.getReader()
  const chunks: Buffer[] = []
  let bytes = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    bytes += value.length
    if (bytes > MAX_MODEL_BYTES) {
      await reader.cancel()
      throw new CodexDirectoryError('models')
    }
    chunks.push(Buffer.from(value))
  }
  const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data)) {
    throw new CodexDirectoryError('models')
  }
  const models = new Set<string>()
  for (const row of body.data) {
    const id: unknown = row?.id
    if (validCodexModel(id) && !id.includes(key)) {
      models.add(id)
    }
    if (models.size === MAX_CODEX_MODELS) {
      break
    }
  }
  if (!models.size) {
    throw new CodexDirectoryError('models')
  }
  return [...models]
}

async function createDirectory(
  path: string,
  input: Extract<CodexProfileToolRequest, { action: 'create' }>
) {
  if (!input.apiKeyEnv) {
    throw new CodexDirectoryError('credentials')
  }
  const profile = linkedProfileMetadata(path, input)
  const config = stringify({
    model_provider: input.provider,
    model: profile.model,
    cli_auth_credentials_store: 'file',
    model_providers: {
      [input.provider]: {
        name: input.provider,
        base_url: profile.baseUrl,
        wire_api: 'responses',
        env_key: profile.apiKeyEnv,
        requires_openai_auth: false,
        supports_websockets: false
      }
    },
    shell_environment_policy: { exclude: [profile.apiKeyEnv, 'ORCAX_CODEX_RELAY_*'] }
  })
  try {
    await mkdir(path, { mode: 0o700 })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'EEXIST') {
      throw new CodexDirectoryError('occupied')
    }
    throw error
  }
  await codexDirectoryIdentity(path)
  await writeFile(join(path, 'config.toml'), config, { flag: 'wx', mode: 0o600 })
}

export async function codexProfileTool(
  request: CodexProfileToolRequest,
  getSettings: () => ProfileSettings
): Promise<CodexProfileToolResult> {
  try {
    const settings = getSettings()
    if (request.action === 'models') {
      const profile = requireCodexProfile(settings, request.id)
      if (
        request.baseUrl !== profile.baseUrl ||
        request.apiKeyEnv !== profile.apiKeyEnv ||
        request.binding !== profile.linked?.binding
      ) {
        return { problem: 'changed' }
      }
      const key = await codexProfileSecret(profile)
      assertCodexProfileCurrent(profile, getSettings().codexProfiles)
      return { models: await listModels(profile, key) }
    }
    const path =
      request.action === 'read'
        ? await checkLinkedCodexPath(requireCodexProfile(settings, request.id).id)
        : expandedCodexPath(request.path.trim())
    await assertIndependentCodexPath(
      path,
      (settings.codexManagedAccounts ?? []).map((account) => account.managedHomePath)
    )
    for (const profile of settings.codexProfiles ?? []) {
      if (!profile.linked) {
        continue
      }
      const { path: other } = await readCodexLink(profile.id)
      if (
        directoryOverlaps(path, other) &&
        (request.action !== 'read' || request.id !== profile.id)
      ) {
        return { problem: 'duplicate' }
      }
    }
    if (request.action === 'create') {
      await createDirectory(path, request)
    }
    const directory = await codexDirectoryIdentity(path)
    const profile = await inspectLinkedCodexHome(directory.path)
    if (request.action === 'link' && profile.linked?.binding !== request.binding) {
      return { problem: 'changed' }
    }
    if (request.action === 'create' || request.action === 'link') {
      await reserveCodexLink(directory)
    }
    return { profile, path: directory.path }
  } catch (error) {
    if (error instanceof CodexDirectoryError) {
      return {
        problem: error.problem,
        ...(error.directoryReason && { directoryReason: error.directoryReason })
      }
    }
    return { problem: request.action === 'models' ? 'models' : 'directory' }
  }
}
