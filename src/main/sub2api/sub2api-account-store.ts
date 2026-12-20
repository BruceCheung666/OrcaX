import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import {
  normalizeSub2ApiBase,
  type Sub2ApiAccount,
  type Sub2ApiAccountError,
  type Sub2ApiResult
} from '../../shared/agent-accounts/usage-credentials/sub2api-accounts'
import { lock } from '../../shared/filesystem/file-lock'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { inCredentialFileOrder, stageCredentialFile } from '../credentials/credential-file-io'
import { requireEncryptedSecretStore } from '../credentials/project-secrets/project-secret-sealing'

const draftSchema = lazyZodSchema(() =>
  z.object({
    id: z.uuid().optional(),
    name: z.string(),
    baseUrl: z.string(),
    apiKey: z.string()
  })
)

const rosterSchema = lazyZodSchema(() =>
  z.object({
    kind: z.literal('sub2api-v1'),
    accounts: z.array(draftSchema.extend({ id: z.uuid(), revision: z.uuid() }))
  })
)

export type Sub2ApiCredential = Sub2ApiAccount & { apiKey: string; revision: string }

class AccountError extends Error {
  constructor(readonly code: Sub2ApiAccountError) {
    super(code)
  }
}

export async function sub2ApiResult<T>(action: () => Promise<T>): Promise<Sub2ApiResult<T>> {
  try {
    return { ok: true, value: await action() }
  } catch (error) {
    return { ok: false, error: error instanceof AccountError ? error.code : 'storage' }
  }
}

export function publicSub2ApiAccounts(accounts: Sub2ApiCredential[]): Sub2ApiAccount[] {
  return accounts.map(({ id, name, baseUrl }) => ({ id, name, baseUrl }))
}

function isValidKey(key: string): boolean {
  return /^[\x21-\x7e]{1,4096}$/.test(key)
}

function isValidName(name: string): boolean {
  return !!name && name.length <= 80 && !/[\p{Cc}\p{Bidi_Control}]/u.test(name)
}

function validatePublicFields(account: Sub2ApiAccount, secrets: string[]): void {
  if (!isValidName(account.name) || secrets.some((key) => account.name.includes(key))) {
    throw new AccountError('invalid-name')
  }
  if (
    normalizeSub2ApiBase(account.baseUrl) !== account.baseUrl ||
    secrets.some((key) => account.baseUrl.includes(key))
  ) {
    throw new AccountError('invalid-url')
  }
}

// The same resolution is required for a connection test and a save. Never move a stored key to a new path, port or site.
export function resolveSub2ApiDraft(
  input: unknown,
  accounts: Sub2ApiCredential[]
): Sub2ApiCredential {
  const parsed = draftSchema.safeParse(input)
  if (!parsed.success) {
    throw new AccountError('invalid-key')
  }
  const { id, name, baseUrl: raw, apiKey: entered } = parsed.data
  const previous = accounts.find((item) => item.id === id)
  if (id && !previous) {
    throw new AccountError('not-found')
  }
  const baseUrl = normalizeSub2ApiBase(raw)
  if (!baseUrl) {
    throw new AccountError('invalid-url')
  }
  const apiKey = entered.trim() || previous?.apiKey || ''
  if (!isValidKey(apiKey)) {
    throw new AccountError('invalid-key')
  }
  if (accounts.some((item) => item.apiKey === apiKey && item.baseUrl !== baseUrl)) {
    throw new AccountError('new-key')
  }
  const account = {
    id: id ?? randomUUID(),
    name: name.trim(),
    baseUrl,
    apiKey,
    revision: randomUUID()
  }
  validatePublicFields(account, [apiKey, ...accounts.map((item) => item.apiKey)])
  for (const item of accounts) {
    if (item.id === id) {
      continue
    }
    validatePublicFields(item, [apiKey])
    if (item.name === account.name || item.apiKey === apiKey) {
      throw new AccountError('duplicate')
    }
  }
  return account
}

function secretStore() {
  const store = requireEncryptedSecretStore()
  if (store.mockKeychain?.() || !store.isEncryptionAvailable('electron-sync')) {
    throw new AccountError('storage')
  }
  return store
}

export class Sub2ApiAccountStore {
  constructor(private readonly path = join(homedir(), '.orca', 'sub2api-accounts.enc')) {}

  private async readUnlocked(): Promise<Sub2ApiCredential[]> {
    let cipher: Buffer
    try {
      cipher = await readFile(this.path)
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return []
      }
      throw new AccountError('storage')
    }
    const store = secretStore()
    const text = store.decryptStringAsync
      ? await store.decryptStringAsync(cipher, 'electron-sync')
      : store.decryptString(cipher)
    const parsed = rosterSchema.safeParse(JSON.parse(text))
    if (!parsed.success) {
      throw new AccountError('storage')
    }
    const accounts = parsed.data.accounts
    const secrets = accounts.map((item) => item.apiKey)
    if (!secrets.every(isValidKey)) {
      throw new AccountError('storage')
    }
    for (const item of accounts) {
      validatePublicFields(item, secrets)
    }
    return accounts
  }

  read(): Promise<Sub2ApiCredential[]> {
    return inCredentialFileOrder(this.path, () => this.readUnlocked())
  }

  save(input: unknown) {
    return this.mutate((accounts) => {
      const next = resolveSub2ApiDraft(input, accounts)
      const index = accounts.findIndex((item) => item.id === next.id)
      if (index === -1) {
        accounts.push(next)
      } else {
        accounts[index] = next
      }
      return next.id
    })
  }

  remove(id: unknown) {
    return this.mutate((accounts) => {
      const index = accounts.findIndex((item) => item.id === id)
      if (index === -1) {
        throw new AccountError('not-found')
      }
      return accounts.splice(index, 1)[0].id
    })
  }

  private mutate(change: (items: Sub2ApiCredential[]) => string) {
    return inCredentialFileOrder(this.path, async () => {
      await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
      const release = await lock(this.path, {
        realpath: false,
        retries: { retries: 5, minTimeout: 60, maxTimeout: 500 }
      })
      try {
        const accounts = await this.readUnlocked()
        const id = change(accounts)
        if (accounts.length === 0) {
          await rm(this.path, { force: true })
        } else {
          const store = secretStore()
          const text = JSON.stringify({ kind: 'sub2api-v1', accounts })
          const cipher = store.encryptStringAsync
            ? await store.encryptStringAsync(text, 'electron-sync')
            : store.encryptString(text)
          if (!cipher.length) {
            throw new AccountError('storage')
          }
          await stageCredentialFile(this.path, cipher, {
            createDirectory: true,
            durable: true,
            requirePrivateWindowsFile: true
          })
        }
        return { id, accounts: publicSub2ApiAccounts(accounts) }
      } finally {
        await release()
      }
    })
  }
}

export const sub2ApiStore = new Sub2ApiAccountStore()
