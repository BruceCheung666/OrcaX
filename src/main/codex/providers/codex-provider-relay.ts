import { randomBytes, randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import type { CodexProvider } from '../../../shared/agent-accounts/codex/codex-providers'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { publishPrivateConfig } from '../../mcp-servers/agent-configs/private-config-publication'
import { fetchWithNodeEnvProxy } from '../../network/node-env-proxy-fetch'
import { sealOrcadSecret } from '../../orcad/credentials/orcad-secret-sealing'
import {
  CODEX_PROVIDER_KEY_ENV,
  listenProviderRelay,
  relayUrl,
  type ProviderAccess,
  type ProviderRelay
} from './codex-provider-forward'
import {
  codexProviderHome,
  ensureProviderDirectory,
  readProviderFile
} from './codex-provider-paths'
import { afterProviderCommit } from './codex-provider-transaction'

const access = new Map<string, ProviderAccess>()
const tickets = new Map<string, { sealed: Buffer; signal: AbortSignal }>()
let listening: Promise<ProviderRelay> | undefined

export function retireProviderAccess(id: string): Promise<void> {
  return afterProviderCommit(`access:${id}`, () => revokeProviderAccess(id))
}

function releaseLocalAccess(id: string): void {
  access.get(id)?.revoked.abort()
  access.delete(id)
}

async function epochPath(id: string): Promise<string> {
  return join(await ensureProviderDirectory(id, 'private'), `${id}.epoch`)
}

async function revokeProviderAccess(id: string): Promise<void> {
  releaseLocalAccess(id)
  await rm(await epochPath(id), { force: true })
}

// A non-secret marker lets a newly started host revoke every older PTY for this provider.
async function daemonEpoch(id: string): Promise<string> {
  const path = await epochPath(id)
  const proposed = randomUUID()
  if (await publishPrivateConfig(path, null, proposed)) {
    return proposed
  }
  const existing = (await readProviderFile(path, 36))?.toString('utf8')
  if (!existing || !/^[0-9a-f-]{36}$/.test(existing)) {
    throw new CodexProviderError('fileChanged')
  }
  return existing
}

async function listen(): Promise<ProviderRelay> {
  try {
    const relay = await listenProviderRelay({
      send: fetchWithNodeEnvProxy,
      lookup: (id) => access.get(id),
      takeTicket(authorization) {
        const ticket = tickets.get(authorization)
        tickets.delete(authorization)
        return ticket && !ticket.signal.aborted ? ticket.sealed : undefined
      }
    })
    getAppEnvironment().onWillQuit(() => {
      for (const id of access.keys()) {
        releaseLocalAccess(id)
      }
      tickets.clear()
      relay.close()
      listening = undefined
    })
    return relay
  } catch {
    listening = undefined
    throw new CodexProviderError('relayUnavailable')
  }
}

// Codex follows 307 redirects with the full conversation. Only the host may contact the upstream.
export async function providerRelayUrl(id: string): Promise<string> {
  const relay = await (listening ??= listen())
  return relayUrl(id, relay.port)
}

export async function issueProviderAccess(
  provider: CodexProvider,
  baseUrl: string,
  key: string
): Promise<string> {
  const { id } = provider
  const models = new Set([provider.model, ...provider.models])
  let grant = access.get(id)
  if (grant && (grant.key !== key || grant.baseUrl !== baseUrl)) {
    await revokeProviderAccess(id)
    grant = undefined
  }
  if (!listening) {
    throw new CodexProviderError('relayUnavailable')
  }
  if (grant) {
    grant.models = models
  } else {
    grant = {
      token: randomBytes(32).toString('hex'),
      baseUrl,
      key,
      models,
      revoked: new AbortController()
    }
    access.set(id, grant)
  }
  return grant.token
}

// Only the daemon's private spawn RPC receives the one-use decryption key. The loopback
// endpoint can return only ciphertext, even to a caller holding a normal Codex bearer.
export async function stageCodexProviderDaemonRelay(
  id: string,
  env: Record<string, string>
): Promise<void> {
  const grant = access.get(id)
  const home = codexProviderHome(id)
  if (!grant || env[CODEX_PROVIDER_KEY_ENV] !== grant.token || env.CODEX_HOME !== home) {
    throw new CodexProviderError('unavailable')
  }
  const epoch = await daemonEpoch(id)
  const relay = await listening
  if (!relay || grant.revoked.signal.aborted) {
    throw new CodexProviderError('unavailable')
  }
  const ticket = randomBytes(32).toString('hex')
  const secret = randomBytes(32)
  const sealed = sealOrcadSecret(
    secret,
    JSON.stringify({
      id,
      home,
      epoch,
      key: grant.key,
      baseUrl: grant.baseUrl,
      models: [...grant.models]
    })
  )
  const authorization = `Bearer ${ticket}`
  tickets.set(authorization, { sealed, signal: grant.revoked.signal })
  setTimeout(() => tickets.delete(authorization), 60_000).unref()
  env[CODEX_PROVIDER_KEY_ENV] = `${relay.port}:${ticket}:${secret.toString('hex')}`
}
