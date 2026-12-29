import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { CodexProviderError } from '#shared/agent-accounts/codex/codex-provider-errors'
import {
  codexProviderBaseUrl,
  validateCodexProviderEndpoint,
  type CodexProvider,
  type CodexProviderEndpoint
} from '#shared/agent-accounts/codex/codex-providers'
import { isPlainRecord as isRecord } from '#shared/validation/plain-record'
import { readEnvironmentVariable } from '#shared/shell/launch/environment-overlay'
import { inCredentialFileOrder, stageCredentialFile } from '../../credentials/credential-file-io'
import { requireEncryptedSecretStore } from '../../credentials/project-secrets/project-secret-sealing'
import { publishPrivateConfig } from '../../mcp-servers/agent-configs/private-config-publication'
import { withFileTransactionLock } from '../../filesystem/file-transaction-lock'
import {
  codexProviderHome,
  ensureProviderDirectory,
  providerEntry,
  readProviderFile
} from '../../codex-provider-access/codex-provider-paths'
import { retireProviderAccess } from '../../codex-provider-access/codex-provider-relay'
import { withCodexProviderSettingsCommit } from '../../codex-provider-access/codex-provider-transaction'

const MAX_SEALED_BYTES = 64 * 1024

function checkedKey(value: unknown): string {
  if (typeof value !== 'string' || !/^[!-~]{1,8192}$/.test(value)) {
    throw new CodexProviderError('invalidKey')
  }
  return value
}

function checkKeyPlacement(
  provider: CodexProviderEndpoint & Partial<CodexProvider>,
  key: string
): void {
  const fields = [provider.id, provider.baseUrl, provider.name, provider.model, provider.apiKeyEnv]
  if (Array.isArray(provider.models)) {
    fields.push(...provider.models)
  }
  if (
    fields.some(
      (value) =>
        typeof value === 'string' && (value === key || (key.length >= 8 && value.includes(key)))
    )
  ) {
    throw new CodexProviderError('invalidKey')
  }
}

function inKeyOrder<T>(id: string, run: (path: string) => Promise<T>): Promise<T> {
  return inCredentialFileOrder(codexProviderHome(id), async () => {
    const directory = await ensureProviderDirectory(id, 'private')
    const path = join(directory, `${id}.sealed`)
    return withFileTransactionLock(path, () => run(path))
  })
}

// A deleted provider may still own conversations. Its ID must never target a different service.
export async function bindProviderEndpoint(
  provider: CodexProviderEndpoint,
  create = true
): Promise<string> {
  validateCodexProviderEndpoint(provider)
  const { id } = provider
  const baseUrl = codexProviderBaseUrl(provider.baseUrl)
  const path = join(await ensureProviderDirectory(id, 'private'), `${id}.binding`)
  const expected = JSON.stringify({ id, baseUrl })
  return inCredentialFileOrder(path, async () => {
    let current = await readProviderFile(path, 4096)
    if (!current) {
      if (!create || (await publishPrivateConfig(path, null, expected))) {
        return baseUrl
      }
      current = await readProviderFile(path, 4096)
    }
    if (current?.toString('utf8') !== expected) {
      throw new CodexProviderError('addressChanged')
    }
    return baseUrl
  })
}

function providerSecretStore() {
  const store = requireEncryptedSecretStore()
  if (!store.isEncryptionAvailable('electron-sync') || store.mockKeychain?.()) {
    throw new CodexProviderError('storeUnavailable')
  }
  return store
}

async function sealKey(id: string, baseUrl: string, apiKey: string): Promise<Buffer> {
  const plaintext = JSON.stringify({ id, baseUrl, apiKey: checkedKey(apiKey) })
  let sealed: Buffer
  try {
    const store = providerSecretStore()
    // Desktop main and its backend can both own the same provider files.
    sealed = store.encryptStringAsync
      ? await store.encryptStringAsync(plaintext, 'electron-sync')
      : store.encryptString(plaintext)
  } catch {
    throw new CodexProviderError('storeUnavailable')
  }
  if (
    !Buffer.isBuffer(sealed) ||
    !sealed.length ||
    sealed.length > MAX_SEALED_BYTES ||
    sealed.includes(plaintext) ||
    (apiKey.length >= 8 && sealed.includes(apiKey))
  ) {
    throw new CodexProviderError('encryptFailed')
  }
  return sealed
}

async function removeKey(id: string, path: string): Promise<void> {
  await retireProviderAccess(id)
  await rm(path, { force: true })
}

async function replaceKey(path: string, sealed: Buffer, previous: Buffer | null): Promise<void> {
  const published = await stageCredentialFile(path, sealed, {
    durable: true,
    requirePrivateWindowsFile: true,
    shouldPublish: async () => {
      const current = await readProviderFile(path, MAX_SEALED_BYTES)
      return current === null ? previous === null : previous !== null && current.equals(previous)
    }
  })
  if (!published) {
    throw new CodexProviderError('fileChanged')
  }
}

// Hold the key lane through the settings commit so launches never observe a pending replacement.
export async function withCodexProviderCredentialUpdate<T>(
  provider: CodexProviderEndpoint,
  apiKey: string | undefined,
  commit: () => Promise<T>
): Promise<T> {
  validateCodexProviderEndpoint(provider)
  const { id, apiKeyEnv } = provider
  const baseUrl = codexProviderBaseUrl(provider.baseUrl)
  if (apiKey !== undefined && apiKeyEnv !== undefined) {
    throw new CodexProviderError('keyConflict')
  }
  const supplied = apiKeyEnv ? readEnvironmentVariable(process.env, apiKeyEnv) : apiKey
  if (supplied) {
    checkKeyPlacement(provider, supplied)
  }
  return inKeyOrder(id, async (path) => {
    if (apiKey === undefined) {
      await bindProviderEndpoint({ id, baseUrl }, false)
      const result = await withCodexProviderSettingsCommit(commit)
      if (apiKeyEnv && (await providerEntry(path))) {
        await removeKey(id, path)
      }
      return result
    }
    const sealed = await sealKey(id, baseUrl, apiKey)
    await bindProviderEndpoint({ id, baseUrl })
    const previous = await readProviderFile(path, MAX_SEALED_BYTES)
    return withCodexProviderSettingsCommit(async () => {
      try {
        await replaceKey(path, sealed, previous)
        const result = await commit()
        await retireProviderAccess(id)
        return result
      } catch (error) {
        // A newer independent write wins over rollback.
        if ((await readProviderFile(path, MAX_SEALED_BYTES))?.equals(sealed)) {
          await (previous ? replaceKey(path, previous, sealed) : rm(path, { force: true }))
        }
        throw error
      }
    })
  })
}

export function saveCodexProviderApiKey(
  provider: CodexProviderEndpoint,
  apiKey: string
): Promise<void> {
  return withCodexProviderCredentialUpdate(provider, apiKey, () => Promise.resolve())
}

export async function clearCodexProviderApiKey(id: string): Promise<void> {
  return inKeyOrder(id, (path) => removeKey(id, path))
}

export async function hasCodexProviderApiKey(id: string): Promise<boolean> {
  return inKeyOrder(id, async (path) =>
    Boolean((await readProviderFile(path, MAX_SEALED_BYTES))?.length)
  )
}

async function readStoredKey(id: string, baseUrl: string, path: string): Promise<string> {
  const sealed = await readProviderFile(path, MAX_SEALED_BYTES)
  if (!sealed) {
    throw new CodexProviderError('keyMissing')
  }
  try {
    const store = providerSecretStore()
    const plaintext = store.decryptStringAsync
      ? await store.decryptStringAsync(sealed, 'electron-sync')
      : store.decryptString(sealed)
    const saved: unknown = JSON.parse(plaintext)
    if (isRecord(saved) && saved.id === id && saved.baseUrl === baseUrl) {
      return checkedKey(saved.apiKey)
    }
  } catch {
    // Encryption backends can include their input in the error.
  }
  throw new CodexProviderError('decryptFailed')
}

export async function withProviderKey<T>(
  provider: CodexProviderEndpoint,
  env: NodeJS.ProcessEnv,
  options: { launch?: boolean; apiKey?: string },
  run: (baseUrl: string, key: string) => T | Promise<T>
): Promise<T> {
  validateCodexProviderEndpoint(provider)
  const { id, apiKeyEnv } = provider
  const baseUrl = codexProviderBaseUrl(provider.baseUrl)
  if (apiKeyEnv && options.apiKey !== undefined) {
    throw new CodexProviderError('keyConflict')
  }
  const supplied = apiKeyEnv ? readEnvironmentVariable(env, apiKeyEnv) : options.apiKey
  return inKeyOrder(id, async (path) => {
    const key =
      apiKeyEnv || options.apiKey !== undefined
        ? checkedKey(supplied)
        : await readStoredKey(id, baseUrl, path)
    checkKeyPlacement(provider, key)
    await bindProviderEndpoint({ id, baseUrl }, options.launch === true)
    return run(baseUrl, key)
  })
}
