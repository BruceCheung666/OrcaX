import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import {
  parseCodexProfile,
  providerBaseUrl,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import type { CodexProfileToolProblem } from '../../../shared/agent-accounts/codex/codex-profile-tools'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { checkLinkedCodexPath, linkedCodexId } from './codex-linked-path'

export class CodexDirectoryError extends Error {
  constructor(readonly problem: CodexProfileToolProblem) {
    super('Cannot use this Codex directory.')
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function readOptionalFile(home: string, file: string, limit: number): Promise<string | null> {
  const path = join(home, file)
  const stat = await lstat(path).catch((error: unknown) => {
    if (isDefinitiveAbsence(error)) {
      return null
    }
    throw error
  })
  if (!stat) {
    return null
  }
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > limit) {
    throw new CodexDirectoryError('directory')
  }
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const current = await handle.stat()
    if (
      !current.isFile() ||
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      current.nlink !== 1 ||
      current.size > limit
    ) {
      throw new CodexDirectoryError('directory')
    }
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

async function verifyStore(home: string): Promise<void> {
  const entries = await readdir(home, { withFileTypes: true })
  for (const entry of entries) {
    const name = entry.name.toLowerCase()
    if (name === '.env' || name === 'auth.json.bak' || name === 'auth.json.backup') {
      throw new CodexDirectoryError('credentials')
    }
    if (['sessions', 'archived_sessions', 'log'].includes(name)) {
      if (!entry.isDirectory()) {
        throw new CodexDirectoryError('directory')
      }
    } else if (
      ['history.jsonl', 'session_index.jsonl'].includes(name) ||
      /\.sqlite(?:-shm|-wal)?$/.test(name)
    ) {
      if (!entry.isFile() || (await lstat(join(home, entry.name))).nlink !== 1) {
        throw new CodexDirectoryError('directory')
      }
    }
  }
}

function fileApiKey(raw: string | null): string | null {
  if (raw === null) {
    return null
  }
  let auth: unknown
  try {
    auth = JSON.parse(raw)
  } catch {
    throw new CodexDirectoryError('credentials')
  }
  if (
    !record(auth) ||
    (auth.auth_mode !== undefined && auth.auth_mode !== 'apikey') ||
    Object.keys(auth).some((key) => !['OPENAI_API_KEY', 'auth_mode'].includes(key)) ||
    typeof auth.OPENAI_API_KEY !== 'string' ||
    !/^[\x21-\x7e]{1,4096}$/.test(auth.OPENAI_API_KEY)
  ) {
    throw new CodexDirectoryError('credentials')
  }
  return auth.OPENAI_API_KEY
}

export function linkedProfileMetadata(
  path: string,
  fields: {
    provider: string
    baseUrl: string
    model: string
    apiKeyEnv: string
  }
): CodexProfile {
  const { provider, model, apiKeyEnv } = fields
  const baseUrl = providerBaseUrl(fields.baseUrl)
  const id = linkedCodexId(path)
  const credentials = apiKeyEnv ? 'env' : 'auth-json'
  const binding = createHash('sha256')
    .update(JSON.stringify([id, provider, baseUrl, model, credentials, apiKeyEnv]))
    .digest('hex')
    .slice(0, 32)
  const result = parseCodexProfile({
    id,
    name: provider,
    baseUrl,
    model,
    apiKeyEnv,
    linked: { provider, configModel: model, credentials, binding }
  })
  if ('problem' in result) {
    throw new CodexDirectoryError(result.problem === 'apiKeyEnv' ? 'credentials' : 'config')
  }
  return result.profile
}

async function readDirectory(home: string) {
  await verifyStore(home)
  const raw = await readOptionalFile(home, 'config.toml', 1024 * 1024)
  if (!raw) {
    throw new CodexDirectoryError('config')
  }
  let config: Record<string, unknown>
  try {
    config = parse(raw)
  } catch {
    throw new CodexDirectoryError('config')
  }
  const provider = config.model_provider
  const model = config.model
  const table = config.model_providers
  if (
    typeof provider !== 'string' ||
    typeof model !== 'string' ||
    !record(table) ||
    !Object.hasOwn(table, provider) ||
    config.profile !== undefined ||
    config.sqlite_home !== undefined ||
    config.log_dir !== undefined
  ) {
    throw new CodexDirectoryError('config')
  }
  const entry = table[provider]
  if (
    !record(entry) ||
    typeof entry.base_url !== 'string' ||
    (entry.wire_api !== undefined && entry.wire_api !== 'responses')
  ) {
    throw new CodexDirectoryError('config')
  }
  if (
    (config.forced_login_method !== undefined && config.forced_login_method !== 'api') ||
    (entry.requires_openai_auth !== undefined && typeof entry.requires_openai_auth !== 'boolean') ||
    [
      'experimental_bearer_token',
      'auth',
      'gateway_oauth',
      'env_http_headers',
      'http_headers',
      'query_params'
    ].some((field) => entry[field] !== undefined) ||
    (entry.env_key !== undefined && typeof entry.env_key !== 'string')
  ) {
    throw new CodexDirectoryError('credentials')
  }
  const key = fileApiKey(await readOptionalFile(home, 'auth.json', 65536))
  const apiKeyEnv =
    typeof entry.env_key === 'string' && entry.env_key !== 'OPENAI_API_KEY' ? entry.env_key : ''
  if (!apiKeyEnv && !key) {
    throw new CodexDirectoryError('credentials')
  }
  if (key && [entry.base_url, provider, model, apiKeyEnv].some((value) => value.includes(key))) {
    throw new CodexDirectoryError('credentials')
  }
  const profile = linkedProfileMetadata(home, {
    provider,
    model,
    apiKeyEnv,
    baseUrl: entry.base_url
  })
  return { profile, key: apiKeyEnv ? null : key }
}

export async function inspectLinkedCodexHome(home: string): Promise<CodexProfile> {
  return (await readDirectory(home)).profile
}

export async function verifyLinkedCodexProfile(profile: CodexProfile, userData?: string) {
  try {
    const home = await checkLinkedCodexPath(profile.id, userData)
    const current = await readDirectory(home)
    const linked = current.profile.linked
    if (
      !linked ||
      !profile.linked ||
      profile.linked.binding !== linked.binding ||
      profile.linked.credentials !== linked.credentials ||
      profile.linked.provider !== linked.provider ||
      profile.linked.configModel !== linked.configModel ||
      profile.baseUrl !== current.profile.baseUrl ||
      profile.apiKeyEnv !== current.profile.apiKeyEnv
    ) {
      throw new CodexDirectoryError('changed')
    }
    return { home, key: current.key, configModel: linked.configModel }
  } catch {
    throw new AgentSessionPreSpawnError(
      'Codex profile directory or credentials changed. Review the profile in Settings.',
      {
        reason: 'codexProfileUnavailable'
      }
    )
  }
}
