import { serveDeviceStoreVerb } from '../../src/mobile-web-shell/native-capabilities/device-store-verb-server'
import { DEVICE_STORE_MAX_VALUE_LENGTH } from '../../src/device-store/device-store-value-codec'
import { deriveHostCacheKey } from '../../src/mobile-web-shell/generations/host-cache-key'
import { shell } from '../crypto'

// Keep commits, reads on a newly opened page, and removal in the order the phone received them.
const revoked = new Set()
let pending = Promise.resolve()
function run(host, table, action, data) {
  const result = pending.then(() => {
    if (action !== 'remove' && table === 'cache' && revoked.has(host)) {
      throw new Error('Pairing revoked')
    }
    return shell.workspaceStore(host, table, action, JSON.stringify(data))
  })
  pending = result.catch(() => {})
  return result
}

const store = {
  async read(host, table, keys) {
    try {
      const values = JSON.parse(await run(host, table, 'read', keys.map(deriveHostCacheKey)))
      return { status: 'ok', values }
    } catch {
      return { status: 'unavailable' }
    }
  },
  async write(host, table, ops) {
    if (ops.some(({ value }) => value !== null && value.length > DEVICE_STORE_MAX_VALUE_LENGTH)) {
      return { written: false, refusal: 'too-large' }
    }
    const rows = ops.map(({ key, value }) => ({ key: deriveHostCacheKey(key), value }))
    const result = await run(host, table, 'write', rows).catch(() => 'unavailable')
    return result === 'written' ? { written: true } : { written: false, refusal: result }
  }
}

export const processDeviceStore = () => store

export function serveWorkspaceStore(hostId, params) {
  return serveDeviceStoreVerb(store, hostId, params)
}

export function setWorkspaceCacheRevoked(hostId, value) {
  if (value) {
    revoked.add(hostId)
    void run(hostId, 'cache', 'remove', null).catch(() => {})
  } else {
    revoked.delete(hostId)
  }
}

export function wipeHostStore(hostId) {
  revoked.delete(hostId)
  return run(hostId, '', 'remove', null)
}
