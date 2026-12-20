import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parse } from 'smol-toml'
import { expect, it } from 'vitest'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getAppEnvironment, setAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { initOrcaProfilePaths } from '../../orca-profiles/profile-storage-paths'
import { prepareCodexProviderDaemonRelay } from './codex-provider-daemon'
import {
  CODEX_PROVIDER_KEY_ENV,
  bindCodexProvidersSettings,
  codexProviderHome,
  prepareCodexProviderLaunch,
  stageCodexProviderDaemonRelay,
  withCodexProviderSettingsCommit
} from './codex-provider-runtime'

function endpoint(args: string[]): string {
  const option = args.find((arg) => arg.startsWith('model_providers='))
  const table = parse(option ?? '').model_providers
  const row = isRecord(table) && table.orcax_alpha
  if (!isRecord(row) || typeof row.base_url !== 'string') {
    throw new Error('Expected a provider URL')
  }
  return `${row.base_url}/responses`
}

it('hands a live PTY an independent relay once and honors revocation after the launching host exits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orcax-provider-owner-'))
  const app = getAppEnvironment()
  const quit: (() => void)[] = []
  const leases: { dispose(): void }[] = []
  const received: string[] = []
  const provider = createServer((request, response) => {
    received.push(`${request.url} ${request.headers.authorization}`)
    response.end('{"object":"response","status":"completed"}')
  })
  try {
    setAppEnvironment({
      ...app,
      getPath: (name) => join(root, name),
      onWillQuit: (callback) => quit.push(callback)
    })
    initOrcaProfilePaths()
    await mkdir(join(root, 'home', '.codex'), { recursive: true })
    await writeFile(join(root, 'home', '.codex', 'AGENTS.md'), 'Shared instructions')
    provider.listen(0, '127.0.0.1')
    await once(provider, 'listening')
    const address = provider.address()
    if (!address || typeof address === 'string') {
      throw new Error('Expected a loopback service')
    }
    const alpha = {
      id: 'alpha',
      enabled: true,
      name: 'Alpha',
      shareInstructions: true,
      apiKeyEnv: 'ALPHA_ACCESS',
      baseUrl: `http://127.0.0.1:${address.port}/v1`,
      model: 'alpha-model',
      models: []
    }
    const settings = { codexProviders: [alpha] }
    async function launch() {
      const { env, args, home } = await prepareCodexProviderLaunch(settings, 'alpha', {
        ALPHA_ACCESS: 'secret-alpha'
      })
      const original = endpoint(args)
      const token = env[CODEX_PROVIDER_KEY_ENV]
      await stageCodexProviderDaemonRelay('alpha', env)
      const staged = { ...env }
      const before = [...args]
      leases.push(await prepareCodexProviderDaemonRelay('alpha', env, args))
      await expect(
        prepareCodexProviderDaemonRelay('alpha', { ...staged }, before)
      ).rejects.toMatchObject({ i18nKey: 'codexProviders.errors.relayUnavailable' })
      const url = endpoint(args)
      const key = env[CODEX_PROVIDER_KEY_ENV]
      expect(url).not.toBe(original)
      expect(key).not.toBe(token)
      expect(key).not.toBe(staged[CODEX_PROVIDER_KEY_ENV])
      expect(JSON.stringify({ env, args, staged })).not.toContain('secret-alpha')
      const epoch = await readFile(join(dirname(home), '.private', 'alpha.epoch'), 'utf8')
      for (const secret of ['secret-alpha', key, token, staged[CODEX_PROVIDER_KEY_ENV]]) {
        expect(epoch).not.toContain(secret)
      }
      return async (bearer = key) => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${bearer}` },
          body: JSON.stringify({ model: 'alpha-model' })
        })
        await response.text()
        return response.status
      }
    }
    const first = await launch()
    const second = await launch()
    quit.splice(0).forEach((stop) => stop())
    await expect(
      withCodexProviderSettingsCommit(async () => {
        await bindCodexProvidersSettings({ codexProviders: [] }, settings)
        throw new Error('Removal failed')
      })
    ).rejects.toThrow('Removal failed')
    const instructions = join(codexProviderHome('alpha'), 'AGENTS.md')
    expect(await readFile(instructions, 'utf8')).toContain('Shared instructions')
    expect(await first()).toBe(200)
    expect(await second()).toBe(200)
    await withCodexProviderSettingsCommit(() =>
      bindCodexProvidersSettings({ codexProviders: [{ ...alpha, enabled: false }] }, settings)
    )
    await expect(readFile(instructions)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await first()).toBe(403)
    const replacement = await launch()
    expect(await second()).toBe(403)
    expect(await replacement()).toBe(200)
    await bindCodexProvidersSettings({ codexProviders: [] }, settings)
    expect(await replacement()).toBe(403)
    expect(received).toEqual(Array(3).fill('/v1/responses Bearer secret-alpha'))
  } finally {
    leases.forEach((lease) => lease.dispose())
    quit.splice(0).forEach((stop) => stop())
    provider.close()
    setAppEnvironment(app)
    initOrcaProfilePaths()
    await rm(root, { recursive: true, force: true })
  }
})
