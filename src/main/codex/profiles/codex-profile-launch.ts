import { createHash } from 'node:crypto'
import { lstat, mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import {
  CODEX_PROFILE_ENV,
  linkedCodexKeyAlias,
  codexProfileProvider,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import {
  readRawTomlConfig,
  writeTomlConfigAtomically
} from '../configuration/toml/config-toml-atomic-write'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { verifyLinkedCodexProfile } from './codex-linked-config'
import { codexProfileHome } from './codex-profile-home'

const PROFILE_SECRET_PREFIX = 'ORCAX_CODEX_RELAY_'
const CODEX_INHERITED_KEYS = [
  CODEX_PROFILE_ENV,
  'OPENAI_API_KEY',
  'OPENAI_BASE_URL',
  'OPENAI_API_BASE',
  'OPENAI_ORG_ID',
  'OPENAI_ORGANIZATION',
  'OPENAI_PROJECT_ID',
  'OPENAI_ACCESS_TOKEN',
  'CODEX_API_KEY',
  'CODEX_ACCESS_TOKEN',
  'CODEX_AUTH_TOKEN',
  'CODEX_TOKEN',
  'CODEX_REFRESH_TOKEN',
  'CODEX_OAUTH_TOKEN',
  'ORCA_CODEX_ISOLATE',
  'ORCA_CODEX_LAUNCH_PREFLIGHT',
  'CODEX_AUTH_FILE',
  'CODEX_SQLITE_HOME',
  'CODEX_PROFILE',
  'CODEX_CONFIG',
  'CODEX_CONFIG_PATH',
  'CODEX_REMOTE',
  'CODEX_REMOTE_AUTH_TOKEN',
  'CODEX_INTERNAL_ORIGINATOR_OVERRIDE',
  'CHATGPT_TOKEN',
  'CHATGPT_ACCESS_TOKEN',
  'CHATGPT_AUTH_TOKEN'
]

// A stale process cannot send its key to an edited endpoint, even after a config reload.
export function codexProfileKeyAlias(profile: CodexProfile): string {
  if (profile.linked) {
    return linkedCodexKeyAlias(profile.linked)
  }
  const hash = createHash('sha256')
    .update(JSON.stringify([profile.id, profile.baseUrl, profile.apiKeyEnv]))
    .digest('hex')
  return `${PROFILE_SECRET_PREFIX}${hash.slice(0, 32).toUpperCase()}_API_KEY`
}

export function codexProfileEnvDeletions(
  env: NodeJS.ProcessEnv,
  profiles: readonly CodexProfile[],
  selected?: CodexProfile
): string[] {
  const alias = selected && codexProfileKeyAlias(selected)
  const keys = new Set(profiles.map((profile) => profile.apiKeyEnv).filter(Boolean))
  if (selected) {
    CODEX_INHERITED_KEYS.forEach((name) => keys.add(name))
    if (selected.apiKeyEnv) {
      keys.add(selected.apiKeyEnv)
    }
  }
  for (const name of [...Object.keys(env), ...Object.keys(process.env)]) {
    const upper = name.toUpperCase()
    if (
      keys.has(upper) ||
      (upper.startsWith(PROFILE_SECRET_PREFIX) && name !== alias) ||
      (selected && /^(OPENAI_|CHATGPT_|CODEX_(?:OAUTH|AUTH|REMOTE|API|SQLITE)_)/.test(upper))
    ) {
      keys.add(name)
    }
  }
  return [...keys]
}

export async function codexProfileSecret(profile: CodexProfile): Promise<string> {
  if (profile.linked) {
    const { key } = await verifyLinkedCodexProfile(profile)
    if (key) {
      return key
    }
  }
  const name = profile.apiKeyEnv
  let key = readEnvironmentVariable(process.env, name, process.platform)
  if (!key) {
    const { resolveLoginShellEnvironment } =
      await import('../../startup/shell-environment/login-shell-environment')
    key = readEnvironmentVariable(
      await resolveLoginShellEnvironment({ refreshAfterMs: 10_000 }),
      name,
      process.platform
    )
  }
  if (!key?.trim() || /[\r\n\0]/.test(key)) {
    throw new AgentSessionPreSpawnError(
      `Missing Codex profile key. Set ${name} on the execution host.`,
      { reason: 'codexProfileUnavailable' }
    )
  }
  return key.trim()
}

export function codexProfileEnvironment(
  input: Record<string, string>,
  profiles: readonly CodexProfile[],
  profile: CodexProfile,
  home: string,
  key: string | null
) {
  const env = { ...input }
  const envToDelete = codexProfileEnvDeletions(env, profiles, profile)
  for (const name of envToDelete) {
    delete env[name]
  }
  for (const name of Object.keys(env)) {
    if (['CODEX_HOME', 'ORCA_CODEX_HOME'].includes(name.toUpperCase())) {
      delete env[name]
    }
  }
  env.CODEX_HOME = home
  const alias = codexProfileKeyAlias(profile)
  if (key !== null) {
    env[alias] = key
  } else {
    delete env[alias]
    envToDelete.push(alias)
  }
  return { env, envToDelete }
}

async function verifyDirectory(directory: string): Promise<void> {
  await mkdir(directory, { mode: 0o700, recursive: true })
  const info = await lstat(directory)
  if (!info.isDirectory() || (process.platform !== 'win32' && (info.mode & 0o077) !== 0)) {
    throw new Error('Unsafe Codex profile directory.')
  }
}

async function verifyHomeEntry(home: string, name: string): Promise<void> {
  try {
    const stat = await lstat(join(home, name))
    const directory = name === 'sessions' || name === 'archived_sessions'
    if (
      name === 'auth.json' ||
      (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
    ) {
      throw new Error('Unexpected credentials or linked data in the Codex profile directory.')
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      throw error
    }
  }
}

export async function verifyCodexProfileHome(home: string): Promise<void> {
  await verifyDirectory(dirname(home))
  await verifyDirectory(home)
  await Promise.all(
    [
      'config.toml',
      'auth.json',
      'hooks.json',
      'sessions',
      'archived_sessions',
      'history.jsonl',
      'session_index.jsonl',
      'state_5.sqlite',
      'state_5.sqlite-shm',
      'state_5.sqlite-wal'
    ].map((name) => verifyHomeEntry(home, name))
  )
}

/** Only this private home is generated. Keep trust choices Codex wrote here, never mirror the system home. */
export async function prepareCodexProfileHome(
  profile: CodexProfile,
  options: { userData?: string; hooks: boolean }
): Promise<string> {
  if (profile.linked) {
    return (await verifyLinkedCodexProfile(profile, options.userData)).home
  }
  const home = codexProfileHome(profile.id, options.userData)
  await verifyCodexProfileHome(home)
  const hooks = options.hooks
    ? await import('./codex-profile-hooks').then(({ isolatedCodexProfileHooks }) =>
        isolatedCodexProfileHooks(home)
      )
    : undefined
  const path = join(home, 'config.toml')
  const previous = readRawTomlConfig(path)
  const prior = previous ? parse(previous) : {}
  const alias = codexProfileKeyAlias(profile)
  const provider = codexProfileProvider(profile.id)
  const config = stringify({
    model: profile.model,
    model_provider: provider,
    cli_auth_credentials_store: 'file',
    model_providers: {
      [provider]: {
        name: profile.name,
        base_url: profile.baseUrl,
        wire_api: 'responses',
        env_key: alias,
        requires_openai_auth: false
      }
    },
    shell_environment_policy: {
      exclude: [
        `${PROFILE_SECRET_PREFIX}*`,
        profile.apiKeyEnv,
        'OPENAI_*',
        'CHATGPT_*',
        'CODEX_API_KEY'
      ]
    },
    ...(prior.projects ? { projects: prior.projects } : {}),
    ...(prior.notice ? { notice: prior.notice } : {}),
    ...(hooks ? { hooks: { state: hooks.state } } : {})
  })
  if (
    config !== previous &&
    !writeTomlConfigAtomically(path, config, previous, { backup: false, refuseWslTarget: true })
  ) {
    throw new Error('Codex profile changed during launch. Try again.')
  }
  if (hooks) {
    hooks.publish()
  } else {
    const hookFile = join(home, 'hooks.json')
    const old = readRawTomlConfig(hookFile)
    if (old !== null && old !== '{"hooks":{}}') {
      if (!writeTomlConfigAtomically(hookFile, '{"hooks":{}}', old, { backup: false })) {
        throw new Error('Codex hooks changed during launch.')
      }
    }
  }
  return home
}
