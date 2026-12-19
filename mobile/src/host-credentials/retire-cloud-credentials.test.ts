import { expect, it, vi } from 'vitest'
import { retireCloudCredentials } from './retire-cloud-credentials'

const storage = new Map<string, string>([
  ['orca:hosts', '[{"id":"one"}]'],
  ['orca:mobile-relay:host-overlays:v2', '[{"hostId":"removed"}]'],
  ['orca:shared-agents:v1', '[{"shareId":"guest","held":"draft"}]']
])
const keys = new Set([
  'orca.host-device-key.one',
  'orca.host-token.one',
  'orca.mobile-relay.credentials.one',
  'orca.mobile-relay.credentials.removed',
  'orca.mobile-relay.direct-upgrade.one',
  'orca.mobile-relay.pairing-journal.v1',
  'orca.shared-agent.guest'
])
let locked = true

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value),
    multiRemove: async (items: string[]) => items.forEach((key) => storage.delete(key))
  }
}))
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }))
vi.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  deleteItemAsync: async (key: string) => {
    if (locked && key === 'orca.shared-agent.guest') {
      throw new Error('locked')
    }
    keys.delete(key)
  }
}))

it('retries an interrupted credential retirement without losing direct credentials or drafts', async () => {
  await expect(retireCloudCredentials()).rejects.toThrow('locked')
  locked = false
  await retireCloudCredentials()
  expect([...keys]).toEqual(['orca.host-device-key.one', 'orca.host-token.one'])
  expect(storage.get('orca:hosts')).toBe('[{"id":"one"}]')
  expect(storage.get('orca:shared-agents:v1')).toContain('draft')
  expect(storage.has('orca:mobile-relay:host-overlays:v2')).toBe(false)
})
