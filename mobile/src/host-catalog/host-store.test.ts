import { beforeEach, describe, expect, it, vi } from 'vitest'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const storage = vi.hoisted(() => new Map<string, string>())
const tokenReads = vi.hoisted(() => new Map<string, Deferred<string | null>>())
const keyReads = vi.hoisted(() => new Map<string, Deferred<unknown>>())

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => storage.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => void storage.set(key, value)),
    removeItem: vi.fn(async (key: string) => void storage.delete(key))
  }
}))
vi.mock('react-native', () => ({ Platform: { OS: 'android' } }))
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0,
  getItemAsync: vi.fn(async () => null),
  setItemAsync: vi.fn(async () => {}),
  deleteItemAsync: vi.fn(async () => {})
}))
vi.mock('expo-crypto', () => ({
  getRandomBytes: (length: number) => new Uint8Array(length),
  getRandomValues: <T extends Uint8Array>(array: T): T => array.fill(0)
}))
vi.mock('../host-credentials/host-device-token-store', () => ({
  readHostDeviceToken: vi.fn((id: string) => tokenReads.get(id)?.promise ?? Promise.resolve(null)),
  writeHostDeviceToken: vi.fn(async () => {})
}))
vi.mock('../host-credentials/host-device-key-store', () => ({
  readHostDeviceKey: vi.fn((id: string) => keyReads.get(id)?.promise ?? Promise.resolve(null)),
  deleteHostDeviceKey: vi.fn(async () => {}),
  evictHostDeviceKeyCache: vi.fn(() => {})
}))
import { dropSharedHostListLoad } from './host-list-load-sharing'
import { loadHostCatalog } from './host-store'
import { writeStoredHostProfiles } from './host-metadata-store'
describe('host-store cold-start catalog loading', () => {
  beforeEach(() => {
    storage.clear()
    tokenReads.clear()
    keyReads.clear()
    dropSharedHostListLoad()
  })

  it('awaits profile device keys before resolving a direct pairing', async () => {
    await writeStoredHostProfiles([
      {
        id: 'host-1',
        name: 'Desk',
        endpoint: 'ws://10.0.0.1:6768',
        publicKeyB64: 'pk1',
        lastConnected: 20
      }
    ])
    dropSharedHostListLoad()

    const tokenGate = deferred<string | null>()
    const keyGate = deferred<unknown>()
    tokenReads.set('host-1', tokenGate)
    keyReads.set('host-1', keyGate)

    const catalogPromise = loadHostCatalog()

    // Resolving only the token must not settle the catalog before its device key loads.
    tokenGate.resolve('raw-bearer-token')
    let settled = false
    void catalogPromise.then(() => {
      settled = true
    })
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(settled).toBe(false)

    keyGate.resolve(null)
    const catalog = await catalogPromise
    expect(catalog.map((entry) => entry.id)).toEqual(['host-1'])
    expect(catalog[0]?.endpoint).toBe('ws://10.0.0.1:6768')
  })
})
