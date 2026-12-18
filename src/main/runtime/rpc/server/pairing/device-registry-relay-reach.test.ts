import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { removeTreeSync } from '../../../../../shared/file-write/windows-transient-lock-removal'
import { DeviceRegistry } from './device-registry'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'orca-device-registry-relay-reach-'))
})

afterEach(() => {
  removeTreeSync(dir)
})

it('retires relay-only grants and their children without changing direct credentials', () => {
  const path = join(dir, 'orca-devices.json')
  const registry = new DeviceRegistry(dir)
  const direct = registry.addDevice('Desktop', 'runtime')
  const row = { name: 'Phone', scope: 'mobile', pairedAt: 100, lastSeenAt: 120 }
  writeFileSync(
    path,
    JSON.stringify([
      {
        ...direct,
        orcaAccount: { id: 'retired', name: 'Old account' },
        relayBinding: { ownerIdentityKey: 'old' }
      },
      { ...row, deviceId: 'relay-only', pairingReach: 'relay', token: 'old-grant' },
      { ...row, deviceId: 'child', parentDeviceId: 'relay-only', token: 'old-child' }
    ])
  )

  const reopened = new DeviceRegistry(dir)
  expect(reopened.validateToken(direct.token)?.deviceId).toBe(direct.deviceId)
  expect(reopened.listDevices().map((device) => device.deviceId)).toEqual([direct.deviceId])
  expect(readFileSync(path, 'utf8')).not.toMatch(/orcaAccount|relayBinding|relay-only|old-child/)
})
