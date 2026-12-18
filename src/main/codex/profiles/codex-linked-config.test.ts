import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { inspectLinkedCodexHome, verifyLinkedCodexProfile } from './codex-linked-config'
import { codexDirectoryIdentity, reserveCodexLink } from './codex-linked-path'
import { prepareCodexProfileHome } from './codex-profile-launch'

it('binds an imported API key to the reviewed provider and directory without rewriting either file', async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'profile-link-'))
  const userData = join(root, 'app')
  const home = join(root, '.codex_gorilla')
  const config = join(home, 'config.toml')
  const auth = join(home, 'auth.json')
  const apiKey = randomUUID()
  const json = JSON.stringify({ OPENAI_API_KEY: apiKey })
  const toml = [
    'model_provider = "gorilla"',
    'model = "gpt-5.4"',
    'cli_auth_credentials_store = "file"',
    'forced_login_method = "api"',
    '[model_providers.gorilla]',
    'name = "Gorilla"',
    'base_url = "https://provider.invalid/v1"',
    'wire_api = "responses"',
    'requires_openai_auth = true',
    'supports_websockets = false',
    '# retained by the CLI'
  ].join('\n')
  vi.stubEnv('HOME', root)
  vi.stubEnv('USERPROFILE', root)
  vi.stubEnv('CODEX_HOME', join(root, '.codex'))
  vi.stubEnv('ORCA_CODEX_HOME', undefined)
  try {
    await mkdir(home, { mode: 0o700 })
    await writeFile(config, toml)
    await writeFile(auth, json)
    const directory = await codexDirectoryIdentity(home)
    const profile = await inspectLinkedCodexHome(directory.path)
    expect(profile.linked?.credentials).toBe('auth-json')
    expect(JSON.stringify(profile)).not.toContain(apiKey)
    await reserveCodexLink(directory, userData)
    await prepareCodexProfileHome(profile, { userData, hooks: true })
    expect(await readFile(config, 'utf8')).toBe(toml)
    expect(await readFile(auth, 'utf8')).toBe(json)

    const verify = () => verifyLinkedCodexProfile(profile, userData)
    await writeFile(config, toml.replace('provider.invalid', 'other.invalid'))
    await expect(verify()).rejects.toThrow()
    await writeFile(config, toml)
    await writeFile(
      auth,
      JSON.stringify({ OPENAI_API_KEY: apiKey, tokens: { access_token: randomUUID() } })
    )
    await expect(verify()).rejects.toThrow()
    await rename(home, join(root, 'old'))
    await mkdir(home, { mode: 0o700 })
    await writeFile(config, toml)
    await writeFile(auth, json)
    await expect(verify()).rejects.toThrow()
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
})
