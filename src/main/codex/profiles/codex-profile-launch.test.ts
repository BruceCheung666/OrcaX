import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { expect, it, vi } from 'vitest'
import {
  normalizeCodexProfiles,
  updateCodexProfiles,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import { validateCodexProfileArgs } from './codex-profile-terminal'
import { codexProfileHome, requireCodexProfile } from './codex-profile-home'
import { codexProfileEnvironment, prepareCodexProfileHome } from './codex-profile-launch'

vi.mock('../trust/project-trust/codex-project-trust-worker-spawn', async () => ({
  spawnCodexProjectTrustWorker: (
    await import('../trust/project-trust/codex-project-trust-worker.test-fixture')
  ).codexProjectTrustTestWorker.factory
}))

const relay: CodexProfile = {
  id: '10000000-0000-4000-a000-000000000001',
  name: 'First',
  model: 'test-alpha',
  baseUrl: 'https://first.invalid/v1',
  apiKeyEnv: 'FIRST_API_KEY'
}

it('keeps credentials and history roots separate through concurrent launches and endpoint edits', async () => {
  const userData = await mkdtemp(join(tmpdir(), 'codex-profiles-'))
  const second = {
    id: '20000000-0000-4000-a000-000000000002',
    name: 'Second',
    model: 'test-beta',
    baseUrl: 'https://second.invalid/v1',
    apiKeyEnv: 'SECOND_API_KEY'
  }
  const profiles = [relay, second]
  const inherited = {
    CODEX_HOME: '/official',
    ORCA_CODEX_HOME: '/official',
    CODEX_SQLITE_HOME: '/official',
    OPENAI_API_KEY: 'fake-official',
    CODEX_API_KEY: 'fake-official',
    CHATGPT_ACCESS_TOKEN: 'fake-oauth',
    OPENAI_BASE_URL: 'https://official.invalid',
    OpenAi_Auth_Token: 'fake-ambient',
    CODEX_OAUTH_TOKEN: 'fake-ambient',
    ORCA_CODEX_PROFILE_ID: second.id,
    ORCA_CODEX_ISOLATE: 'fake-ambient',
    ORCA_CODEX_LAUNCH_PREFLIGHT: 'fake-preflight',
    ORCAX_CODEX_RELAY_STALE_API_KEY: 'fake-prior',
    FIRST_API_KEY: 'fake-first',
    SECOND_API_KEY: 'fake-second'
  }
  try {
    const prepare = (profile: CodexProfile) =>
      prepareCodexProfileHome(profile, { userData, hooks: false })
    const [firstHome, secondHome] = await Promise.all(profiles.map(prepare))
    expect(firstHome).not.toBe(secondHome)
    const first = codexProfileEnvironment(inherited, profiles, relay, firstHome, 'fake-first')
    const other = codexProfileEnvironment(inherited, profiles, second, secondHome, 'fake-second')
    const raw = await readFile(join(firstHome, 'config.toml'), 'utf8')
    expect(raw).not.toContain('fake-')
    const config = parse(raw)
    const provider = 'orcax_relay_1000000000004000a000000000000001'
    expect(config).toMatchObject({
      model_provider: provider,
      model: 'test-alpha',
      cli_auth_credentials_store: 'file',
      model_providers: {
        [provider]: {
          wire_api: 'responses',
          requires_openai_auth: false,
          base_url: 'https://first.invalid/v1'
        }
      }
    })
    const alias = raw.match(/env_key = "([^"]+)"/)?.[1]
    if (!alias) {
      throw new Error('No relay key reference')
    }
    expect(first.env).toEqual({ CODEX_HOME: firstHome, [alias]: 'fake-first' })
    expect(other.env[alias]).toBeUndefined()
    expect(Object.values(other.env).sort()).toEqual([secondHome, 'fake-second'].sort())
    expect(inherited.CODEX_HOME).toBe('/official')
    expect(first.envToDelete).toEqual(
      expect.arrayContaining([
        'CODEX_SQLITE_HOME',
        'OPENAI_API_KEY',
        'CHATGPT_ACCESS_TOKEN',
        'ORCA_CODEX_PROFILE_ID',
        'FIRST_API_KEY',
        'SECOND_API_KEY'
      ])
    )

    const changed = await prepare({ ...relay, baseUrl: 'https://changed.invalid/v1' })
    expect(changed).toBe(firstHome)
    expect(await readFile(join(changed, 'config.toml'), 'utf8')).not.toContain(alias)
    await link(join(firstHome, 'config.toml'), join(secondHome, 'history.jsonl'))
    await expect(prepare(second)).rejects.toThrow(/linked/)
    await writeFile(join(firstHome, 'auth.json'), '{"tokens":{"access_token":"fake-oauth"}}')
    await expect(prepare(relay)).rejects.toThrow(/credentials/)
  } finally {
    await rm(userData, { recursive: true, force: true })
  }
})

it('persists only validated references and never resolves deleted profiles by name', () => {
  expect(normalizeCodexProfiles([{ ...relay, key: 'plaintext', apiKey: 'plaintext' }])).toEqual([
    relay
  ])
  expect(normalizeCodexProfiles([relay, { ...relay, baseUrl: 'https://wrong.invalid' }])).toEqual(
    []
  )
  const add = (profile: CodexProfile) =>
    updateCodexProfiles([], { type: 'save-codex-profile', profile, create: true })
  for (const apiKeyEnv of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CHATGPT_API_KEY', 'sk-example']) {
    expect(() => add({ ...relay, apiKeyEnv })).toThrow()
  }
  for (const baseUrl of [
    'http://external.invalid',
    'https://user:password@example.invalid',
    'https://example.invalid/v1?key=secret'
  ]) {
    expect(() => add({ ...relay, baseUrl })).toThrow()
  }
  expect(() => codexProfileHome('../.codex', '/tmp')).toThrow()
  const empty = updateCodexProfiles(add(relay), { type: 'remove-codex-profile', id: relay.id })
  expect(() =>
    updateCodexProfiles(empty, { type: 'save-codex-profile', profile: relay, create: false })
  ).toThrow()
  const replacement = add({ ...relay, id: '30000000-0000-4000-a000-000000000003' })
  expect(() => requireCodexProfile({ codexProfiles: replacement }, relay.id)).toThrow()
})

it('rejects provider overrides appended to a saved Codex launch with valid permission flags', () => {
  const provider = 'orcax_relay_1000000000004000a000000000000001'
  const args = [
    '-c',
    `model_provider=${provider}`,
    '-c',
    'cli_auth_credentials_store=file',
    '-c',
    'forced_login_method=api',
    '-a',
    'on-request',
    '-s',
    'read-only',
    '-c',
    'approvals_reviewer=user',
    '-m',
    'test-alpha'
  ].join(' ')
  expect(() => validateCodexProfileArgs(relay, args)).not.toThrow()
  const override = `-c model_providers.${provider}.base_url=https://elsewhere.invalid`
  expect(() => validateCodexProfileArgs(relay, `${args} ${override}`)).toThrow()
})
