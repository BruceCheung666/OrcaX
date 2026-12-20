import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { _resetSecretStoreForTests, setSecretStore } from '../../shared/secure-storage/secret-store'
import { normalizeSub2ApiBase } from '../../shared/agent-accounts/usage-credentials/sub2api-accounts'
import {
  publicSub2ApiAccounts,
  resolveSub2ApiDraft,
  Sub2ApiAccountStore,
  sub2ApiResult
} from './sub2api-account-store'

const draft = {
  name: 'Work',
  baseUrl: 'https://example.org/mount/v1/',
  apiKey: 'sk-local-fake-only'
}

describe('Sub2API credential scope', () => {
  afterEach(() => _resetSecretStoreForTests())

  it('only allows HTTPS and loopback HTTP, with no URL credentials, queries or fragments', () => {
    expect(normalizeSub2ApiBase('https://EXAMPLE.org:443/mount/v1/usage/')).toBe(
      'https://example.org/mount'
    )
    expect(normalizeSub2ApiBase('http://[::1]:8080/v1')).toBe('http://[::1]:8080')
    for (const url of [
      'https://example.org/%2fsecret',
      'https://example.org/\u0000key',
      'http://localhost.evil',
      'http://192.168.1.1',
      'ftp://localhost',
      'https://user:secret@example.org',
      'https://example.org?a=b',
      'https://example.org#key',
      'https://localhost\\@example.org',
      'http://localhost@evil.org',
      '//localhost'
    ]) {
      expect(normalizeSub2ApiBase(url)).toBeNull()
    }
  })

  it('rejects both implicit and explicit key reuse after changing origin or mount path', () => {
    const existing = resolveSub2ApiDraft(draft, [])
    const edit = { ...draft, id: existing.id, apiKey: '', name: 'New name' }
    expect(resolveSub2ApiDraft(edit, [existing]).apiKey).toBe(draft.apiKey)
    for (const baseUrl of [
      'https://other.example',
      'https://example.org:8443/mount',
      'https://example.org/other'
    ]) {
      for (const apiKey of ['', draft.apiKey]) {
        expect(() => resolveSub2ApiDraft({ ...edit, baseUrl, apiKey }, [existing])).toThrow(
          'new-key'
        )
      }
      expect(
        resolveSub2ApiDraft({ ...edit, baseUrl, apiKey: 'sk-replaced' }, [existing]).apiKey
      ).toBe('sk-replaced')
    }
    expect(() =>
      resolveSub2ApiDraft({ ...draft, name: 'Another', baseUrl: 'https://other.example' }, [
        existing
      ])
    ).toThrow('new-key')
    expect(() => resolveSub2ApiDraft({ ...edit, name: draft.apiKey }, [existing])).toThrow(
      'invalid-name'
    )
    expect(JSON.stringify(publicSub2ApiAccounts([existing]))).not.toContain(draft.apiKey)
  })

  it('fails closed on weak encryption and keeps concurrent edits and deletion durable without exposing the secret', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sub2api-test-'))
    const path = join(dir, 'accounts.enc')
    const store = new Sub2ApiAccountStore(path)
    const sealed = new Map<string, string>()
    let protectedStore = false
    setSecretStore({
      isEncryptionAvailable: () => true,
      describeProtectionGap: () => null,
      describeSealing: () =>
        protectedStore ? { kind: 'os-keychain' } : { kind: 'none', reason: draft.apiKey },
      encryptString: (text) => {
        const ref = String(sealed.size)
        sealed.set(ref, text)
        return Buffer.from(ref)
      },
      decryptString: (blob) => sealed.get(blob.toString()) ?? ''
    })
    try {
      expect(await sub2ApiResult(() => store.save(draft))).toEqual({ ok: false, error: 'storage' })
      await expect(readFile(path)).rejects.toMatchObject({ code: 'ENOENT' })
      protectedStore = true
      const [first] = await Promise.all([
        store.save(draft),
        store.save({ ...draft, name: 'Other', apiKey: 'sk-second' })
      ])
      expect(JSON.stringify(first)).not.toContain(draft.apiKey)
      expect(await readFile(path, 'utf8')).not.toContain(draft.apiKey)
      const next = new Sub2ApiAccountStore(path)
      expect((await next.read()).map((item) => item.name)).toEqual(['Work', 'Other'])
      await next.remove(first.id)
      expect((await store.read()).map((item) => item.name)).toEqual(['Other'])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
