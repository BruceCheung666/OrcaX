import { once } from 'node:events'
import * as fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  codexProviderModelOptions,
  type CodexProvider
} from '../../../shared/agent-accounts/codex/codex-providers'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getAppEnvironment, setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { getSecretStore, setSecretStore } from '../../../shared/secure-storage/secret-store'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { createOrcadSecretStore } from '../../orcad/credentials/orcad-secret-store'
import {
  CODEX_PROVIDER_KEY_ENV,
  bindCodexProvidersSettings,
  clearCodexProviderApiKey,
  codexProviderHome,
  fetchCodexProviderModels,
  hasCodexProviderApiKey,
  prepareCodexProviderLaunch,
  saveCodexProviderApiKey,
  testCodexProviderConnection,
  withCodexProviderCredentialUpdate
} from './codex-provider-runtime'

let root: string
let personal: string
const cleanup: (() => void)[] = []
beforeEach(async () => {
  root = await fs.mkdtemp(join(tmpdir(), 'orcax-provider-'))
  personal = join(root, 'personal')
  const app = getAppEnvironment()
  const secrets = getSecretStore()
  cleanup.push(() => {
    setAppEnvironment(app)
    setSecretStore(secrets)
    initOrcaProfilePaths()
  })
  setAppEnvironment({
    ...app,
    getPath: (name) => (name === 'home' ? personal : join(root, 'profile')),
    onWillQuit: (callback) => cleanup.push(callback)
  })
  initOrcaProfilePaths()
})

afterEach(async () => {
  while (cleanup.length) {
    cleanup.pop()?.()
  }
  await fs.rm(root, { recursive: true, force: true })
})

async function encryptedHost(): Promise<void> {
  const store = createOrcadSecretStore()
  await store.prepare({
    keyDir: root,
    env: {},
    legacyKeyring: null,
    machineIdentity: () => 'provider-test-host'
  })
  setSecretStore(store)
}

async function listen(server: Server): Promise<string> {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  cleanup.push(() => server.close())
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Expected a loopback service')
  }
  return `http://127.0.0.1:${address.port}`
}

async function service(id: string) {
  const received: string[] = []
  const server = createServer(async (req, res) => {
    const key = req.headers.authorization
    let body = ''
    for await (const chunk of req) {
      body += chunk
    }
    received.push([req.method, req.url, key, body && JSON.parse(body).model].join(' '))
    if (req.url === '/v1/models') {
      res.end(
        JSON.stringify({
          data: [
            {
              id,
              supported_reasoning_levels: [{ effort: 'high' }, { effort: 'low' }],
              default_reasoning_level: 'high',
              service_tiers: ['priority', 'unknown']
            },
            { id },
            { id: 'secret-alpha' },
            { id: 'bad\nmodel' },
            { id: 'hidden', hidden: true }
          ]
        })
      )
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: {"type":"response.completed","response":{"status":"completed"}}\n\n')
  })
  const provider: CodexProvider = {
    id,
    enabled: true,
    name: id,
    model: id,
    models: [],
    baseUrl: `${await listen(server)}/v1`
  }
  return { provider, received }
}

type Launch = Awaited<ReturnType<typeof prepareCodexProviderLaunch>>

async function send(launch: Launch, model: string, token = launch.env[CODEX_PROVIDER_KEY_ENV]) {
  const config = parse(await fs.readFile(join(launch.home, 'config.toml'), 'utf8'))
  const selected = config.model_provider
  const provider =
    typeof selected === 'string' &&
    isRecord(config.model_providers) &&
    config.model_providers[selected]
  if (!isRecord(provider) || typeof provider.base_url !== 'string') {
    throw new Error('Missing managed provider')
  }
  const response = await fetch(`${provider.base_url}/responses`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: JSON.stringify({ model })
  })
  await response.text()
  return response.status
}

it('routes only the explicitly bound model and host secret, including after a default change', async () => {
  await encryptedHost()
  const a = await service('alpha')
  const b = await service('beta')
  b.provider.apiKeyEnv = 'BETA_ACCESS'
  const settings = { codexProviders: [a.provider, b.provider], defaultCodexProviderId: 'beta' }
  const env = {
    BETA_ACCESS: 'secret-beta',
    ALIAS: 'Bearer secret-beta',
    ANTHROPIC_AUTH_TOKEN: 'secret-gamma',
    OPENAI_API_KEY: 'official-secret',
    CODEX_SQLITE_HOME: personal,
    CODEX_HOME: personal,
    ORCA_CODEX_HOME: personal
  }
  await saveCodexProviderApiKey(a.provider, 'secret-alpha')
  const alpha = await prepareCodexProviderLaunch(settings, 'alpha', env)
  settings.defaultCodexProviderId = 'alpha'
  const beta = await prepareCodexProviderLaunch(settings, 'beta', env)
  for (const launch of [alpha, beta]) {
    expect(launch.env.CODEX_SQLITE_HOME).toBe(launch.home)
    expect(launch.env.CODEX_HOME).toBe(launch.home)
    expect(JSON.stringify(launch)).not.toMatch(/secret-(alpha|beta|gamma)|official-secret/)
    expect(launch.envToDelete).toEqual(
      expect.arrayContaining(['BETA_ACCESS', 'ALIAS', 'OPENAI_API_KEY', 'ORCA_CODEX_HOME'])
    )
  }
  expect(alpha.home).not.toBe(beta.home)
  expect(await send(alpha, 'alpha', beta.env[CODEX_PROVIDER_KEY_ENV])).toBe(403)
  expect(await send(beta, 'alpha')).toBe(400)
  expect(await send(beta, 'beta')).toBe(200)
  expect(await send(alpha, 'alpha')).toBe(200)
  await testCodexProviderConnection(b.provider, undefined, env)
  const imported = await fetchCodexProviderModels(a.provider)
  expect(imported).toEqual({
    models: ['alpha'],
    modelCapabilities: [
      { id: 'alpha', efforts: ['high', 'low'], defaultEffort: 'high', serviceTiers: ['priority'] }
    ]
  })
  expect(codexProviderModelOptions({ ...a.provider, ...imported })[0]).toMatchObject({
    isDefault: true,
    efforts: [{ value: 'low' }, { value: 'high' }],
    supportsFastMode: true
  })
  await bindCodexProvidersSettings({ codexProviders: [b.provider] }, settings)
  expect(await send(alpha, 'alpha')).toBe(403)
  expect(a.received).toEqual([
    'POST /v1/responses Bearer secret-alpha alpha',
    'GET /v1/models Bearer secret-alpha '
  ])
  expect(b.received).toEqual([
    'POST /v1/responses Bearer secret-beta beta',
    'POST /v1/responses Bearer secret-beta beta'
  ])
})

it('rolls back an interrupted credential replacement before a queued launch can read it', async () => {
  const { provider, received } = await service('alpha')
  await expect(saveCodexProviderApiKey(provider, 'secret-alpha')).rejects.toMatchObject({
    i18nKey: 'codexProviders.errors.storeUnavailable'
  })
  expect(await hasCodexProviderApiKey(provider.id)).toBe(false)
  await encryptedHost()
  const settings = { codexProviders: [provider] }
  const reject = async () => {
    await bindCodexProvidersSettings(settings)
    throw new Error('Settings write failed')
  }
  await expect(withCodexProviderCredentialUpdate(provider, 'secret-first', reject)).rejects.toThrow(
    'Settings write failed'
  )
  expect(await hasCodexProviderApiKey(provider.id)).toBe(false)
  await saveCodexProviderApiKey(provider, 'secret-alpha')
  const failed = withCodexProviderCredentialUpdate(provider, 'secret-replaced', reject)
  const launch = prepareCodexProviderLaunch(settings, provider.id, {})
  await expect(failed).rejects.toThrow('Settings write failed')
  const prepared = await launch
  expect(await send(prepared, 'alpha')).toBe(200)
  const folder = join(dirname(prepared.home), '.private')
  for (const file of await fs.readdir(folder)) {
    expect((await fs.readFile(join(folder, file))).includes('secret-')).toBe(false)
  }
  const byEnv = { ...provider, apiKeyEnv: 'ALPHA_KEY' }
  await expect(
    withCodexProviderCredentialUpdate(byEnv, undefined, async () => {
      await bindCodexProvidersSettings({ codexProviders: [byEnv] }, settings)
      throw new Error('Not committed')
    })
  ).rejects.toThrow('Not committed')
  expect(await send(prepared, 'alpha')).toBe(200)
  await clearCodexProviderApiKey(provider.id)
  expect(await send(prepared, 'alpha')).toBe(403)
  expect(await hasCodexProviderApiKey(provider.id)).toBe(false)
  await expect(
    saveCodexProviderApiKey({ ...provider, baseUrl: 'https://other.example/v1' }, 'other-key')
  ).rejects.toMatchObject({ i18nKey: 'codexProviders.errors.addressChanged' })
  expect(received).toEqual(Array(2).fill('POST /v1/responses Bearer secret-alpha alpha'))
})

it('never follows provider redirects with a bearer or a conversation', async () => {
  const target = await service('target')
  const redirect = createServer((req, res) => {
    res.writeHead(307, { location: `${target.provider.baseUrl}${req.url}` })
    res.end(req.headers.authorization)
  })
  const provider = {
    ...target.provider,
    baseUrl: await listen(redirect),
    apiKeyEnv: 'CUSTOM_KEY'
  }
  const env = { CUSTOM_KEY: 'secret-redirect' }
  const redirected = { i18nKey: 'codexProviders.errors.redirected' }
  await expect(fetchCodexProviderModels(provider, undefined, env)).rejects.toMatchObject(redirected)
  const test = testCodexProviderConnection(provider, undefined, env)
  await expect(test).rejects.toMatchObject(redirected)
  const prepared = await prepareCodexProviderLaunch({ codexProviders: [provider] }, 'target', env)
  expect(await send(prepared, 'target')).toBe(502)
  expect(target.received).toEqual([])
})

it('preserves provider history and trust while withdrawing only opted-in personal files', async () => {
  expect(() => codexProviderHome('../alpha')).toThrow()
  const provider: CodexProvider = {
    id: 'alpha',
    name: 'Alpha',
    enabled: true,
    baseUrl: 'https://example.test/v1',
    model: 'test',
    models: [],
    apiKeyEnv: 'ALPHA_KEY',
    shareSkills: true,
    shareInstructions: true
  }
  const settings = { codexProviders: [provider] }
  const launch = () => prepareCodexProviderLaunch(settings, 'alpha', { ALPHA_KEY: 'secret-alpha' })
  await fs.mkdir(join(personal, '.agents', 'skills'), { recursive: true })
  await fs.mkdir(join(personal, '.codex', 'skills'), { recursive: true })
  await fs.writeFile(join(personal, '.codex', 'AGENTS.md'), 'opted-in instructions')
  await fs.writeFile(join(personal, '.codex', 'auth.json'), 'official login')
  const { home, env } = await launch()
  const instructions = join(home, 'AGENTS.md')
  const skills = join(env.HOME, '.agents', 'skills')
  expect(await fs.readFile(instructions, 'utf8')).toContain('opted-in instructions')
  expect((await fs.readdir(skills)).sort()).toEqual(['agents', 'codex'])
  expect(await fs.readdir(home)).not.toContain('auth.json')
  const config = join(home, 'config.toml')
  const history = join(home, 'history.jsonl')
  await fs.appendFile(config, '\n[projects."folder"]\ntrust_level = "trusted"\n')
  await fs.writeFile(history, 'provider history')
  const previous = { codexProviders: [{ ...provider }] }
  provider.shareInstructions = false
  provider.shareSkills = false
  provider.name = 'New label'
  await bindCodexProvidersSettings(settings, previous)
  expect(await fs.readdir(skills)).toEqual([])
  expect(await fs.readdir(home)).not.toContain('AGENTS.md')
  await launch()
  expect(await fs.readFile(config, 'utf8')).toContain('trust_level = "trusted"')
  expect(await fs.readFile(history, 'utf8')).toBe('provider history')
  await fs.symlink(
    join(personal, '.codex'),
    join(home, 'sessions'),
    process.platform === 'win32' ? 'junction' : 'dir'
  )
  await expect(launch()).rejects.toMatchObject({ i18nKey: 'codexProviders.errors.unsafeHome' })
})
