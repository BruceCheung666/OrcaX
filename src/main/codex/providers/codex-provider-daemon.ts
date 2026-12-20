import { randomBytes } from 'node:crypto'
import { unwatchFile, watchFile } from 'node:fs'
import { request } from 'node:http'
import { dirname, isAbsolute, join } from 'node:path'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import {
  codexProviderBaseUrl,
  isCodexProviderId,
  isCodexProviderModel
} from '../../../shared/agent-accounts/codex/codex-providers'
import { isRecord } from '../../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { openOrcadSecret } from '../../orcad/credentials/orcad-secret-sealing'
import { readProviderFile } from './codex-provider-files'
import {
  CODEX_PROVIDER_KEY_ENV,
  listenProviderRelay,
  relayUrl,
  type ProviderAccess
} from './codex-provider-forward'

function claimTicket(port: number, ticket: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const client = request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/daemon',
        method: 'POST',
        headers: { authorization: `Bearer ${ticket}` },
        agent: false,
        signal: AbortSignal.timeout(5000)
      },
      (response) => {
        const chunks: Buffer[] = []
        let size = 0
        response.on('error', reject)
        if (response.statusCode !== 200) {
          response.destroy()
          reject(new CodexProviderError('unavailable'))
          return
        }
        response.on('data', (chunk: Buffer) => {
          size += chunk.length
          if (size > 1024 * 1024) {
            response.destroy(new CodexProviderError('unsafeResponse'))
          } else {
            chunks.push(chunk)
          }
        })
        response.on('end', () => resolve(Buffer.concat(chunks, size)))
      }
    )
    client.on('error', reject)
    client.end()
  })
}

async function acquire(
  id: string,
  home: string,
  handoff: string
): Promise<{ grant: ProviderAccess; epoch: string; port: number }> {
  const match = /^([1-9]\d{0,4}):([a-f0-9]{64}):([a-f0-9]{64})$/.exec(handoff)
  if (match && isAbsolute(home)) {
    const port = Number(match[1])
    const sealed = await claimTicket(port, match[2])
    const contents: unknown = JSON.parse(openOrcadSecret(Buffer.from(match[3], 'hex'), sealed))
    if (
      isRecord(contents) &&
      contents.id === id &&
      contents.home === home &&
      typeof contents.epoch === 'string' &&
      typeof contents.key === 'string' &&
      /^[!-~]{1,8192}$/.test(contents.key) &&
      typeof contents.baseUrl === 'string' &&
      Array.isArray(contents.models) &&
      contents.models.every(isCodexProviderModel)
    ) {
      return {
        grant: {
          token: randomBytes(32).toString('hex'),
          key: contents.key,
          baseUrl: codexProviderBaseUrl(contents.baseUrl),
          models: new Set(contents.models),
          revoked: new AbortController()
        },
        epoch: contents.epoch,
        port
      }
    }
  }
  throw new CodexProviderError('unavailable')
}

async function holdRelay(id: string, home: string, epoch: string, grant: ProviderAccess) {
  const path = join(dirname(home), '.private', `${id}.epoch`)
  const changed = () => {
    void current()
  }
  const revoke = () => {
    unwatchFile(path, changed)
    grant.revoked.abort()
    grant.key = ''
  }
  async function current(): Promise<boolean> {
    const marker = await readProviderFile(path, 36).catch(() => null)
    if (marker?.toString('utf8') !== epoch) {
      revoke()
    }
    return !grant.revoked.signal.aborted
  }
  watchFile(path, { persistent: false, interval: 1000 }, changed)
  try {
    if (!(await current())) {
      throw new CodexProviderError('unavailable')
    }
    const relay = await listenProviderRelay({
      lookup: (target) => (target === id && !grant.revoked.signal.aborted ? grant : undefined),
      isCurrent: current,
      // Relocated terminal hosts have no Electron or third-party proxy packages.
      send: (input, init) => fetch(input, init)
    })
    return {
      port: relay.port,
      dispose() {
        revoke()
        relay.close()
      }
    }
  } catch (error) {
    revoke()
    throw error
  }
}

// Keep the listener bound until the physical PTY exits, including while revoked. No other
// process can take over its port and receive a still-running Codex client's conversations.
export async function prepareCodexProviderDaemonRelay(
  id: string | undefined,
  env: Record<string, string>,
  args: string[]
): Promise<{ dispose(): void }> {
  const handoff = env[CODEX_PROVIDER_KEY_ENV]
  delete env[CODEX_PROVIDER_KEY_ENV]
  try {
    if (!isCodexProviderId(id) || !handoff || !env.CODEX_HOME) {
      throw new CodexProviderError('unavailable')
    }
    const { grant, port, epoch } = await acquire(id, env.CODEX_HOME, handoff)
    const prior = `,base_url="${relayUrl(id, port)}",`
    const index = args.findIndex(
      (arg, i) =>
        args[i - 1] === '-c' &&
        arg.startsWith(`model_providers={orcax_${id}={`) &&
        arg.includes(prior)
    )
    if (index === -1) {
      throw new CodexProviderError('unsafeConfig')
    }
    const relay = await holdRelay(id, env.CODEX_HOME, epoch, grant)
    args[index] = args[index].replace(prior, `,base_url="${relayUrl(id, relay.port)}",`)
    env[CODEX_PROVIDER_KEY_ENV] = grant.token
    return { dispose: relay.dispose }
  } catch {
    // Do not propagate request headers, decrypted material, or the handoff on startup errors.
    throw new CodexProviderError('relayUnavailable')
  }
}
