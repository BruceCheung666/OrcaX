import { Alert } from 'react-native'
import { withPersonalName } from '../src/host-catalog/host-name-identity'
import {
  evictHostDeviceKeyCache,
  hostDeviceKeyStorageKey,
  readHostDeviceKey
} from '../src/host-credentials/host-device-key-store'
import {
  isMigratedDeviceToken,
  migratedDeviceTokenFor
} from '../src/host-credentials/mobile-device-key'
import { deriveHostCacheKey } from '../src/mobile-web-shell/generations/host-cache-key'
import { parsePairingCode, readDirectPairingOffer } from '../src/pairing/pairing'
import { translate } from '../src/i18n/mobile-i18n'
import { shell } from './crypto'
import preferences from './platform/preferences'

const slots = 8
const descriptors = new Map()
let pending = Promise.resolve()
let storageWarning = false
const lastOpenedKey = (id) => 'orca:harmony:lastOpened:' + id

function directOffer(input) {
  const offer = readDirectPairingOffer(input)
  if (offer.scope === 'runtime' || !/^wss?:\/\/[^/?#@\s]+(?:\/[^?#\s]*)?$/.test(offer.endpoint)) {
    throw new Error('Expected a direct pairing')
  }
  return offer
}

export function pairingOffer(code) {
  try {
    return directOffer(parsePairingCode(code.trim()))
  } catch {
    return null
  }
}

// Keep the key and offer in one secure slot. Only profileOf projects the public host fields.
async function readComputers() {
  const computers = []
  for (let slot = 0; slot < slots; slot++) {
    const value = await shell.pairing(slot, 'read', '')
    if (!value) {
      continue
    }
    const { name, offer, deviceKey, lastConnected, personalName, lastKnownMachineName } =
      JSON.parse(value)
    computers.push({
      slot,
      name,
      offer: directOffer(offer),
      deviceKey,
      lastConnected: Number.isFinite(lastConnected) ? lastConnected : 0,
      personalName,
      lastKnownMachineName: lastKnownMachineName ?? name
    })
  }
  return computers
}

function idOf(item) {
  return deriveHostCacheKey(item.offer.publicKeyB64)
}
function profileOf(item) {
  const id = idOf(item)
  const descriptor = descriptors.get(id)
  const { endpoint, deviceToken, publicKeyB64 } = item.offer
  const lastKnownMachineName = descriptor?.machineName ?? item.lastKnownMachineName
  return {
    id,
    endpoint,
    deviceToken,
    publicKeyB64,
    name: item.personalName ?? lastKnownMachineName ?? item.name,
    personalName: item.personalName,
    lastKnownMachineName,
    lastKnownHostPlatform: descriptor?.platform ?? undefined,
    lastKnownHostMachine: descriptor?.machine ?? undefined,
    lastConnected: item.lastConnected
  }
}

let lastHosts = null
export function peekHosts() {
  return lastHosts
}

export async function loadHosts() {
  await pending
  const revision = pending
  const computers = await readComputers()
  const hosts = await Promise.all(
    computers.map(async (item) => {
      const host = profileOf(item)
      await readHostDeviceKey(host.id, JSON.stringify(item.deviceKey) ?? null)
      const lastOpened = Number(await preferences.getItem(lastOpenedKey(host.id)).catch(() => null))
      return Number.isFinite(lastOpened) && lastOpened > host.lastConnected
        ? { ...host, lastConnected: lastOpened }
        : host
    })
  )
  if (revision === pending) {
    lastHosts = hosts
  }
  return hosts
}

export async function loadHostCatalog() {
  const hosts = await loadHosts().catch((error) => {
    if (!storageWarning) {
      storageWarning = true
      Alert.alert(
        translate('home.screen.pairingCheckFailed', 'Could not check pairing'),
        translate(
          'webShell.shellStateScreen.hostProfileUnreadable',
          'Could not read this host on your device. Try again.'
        )
      )
    }
    throw error
  })
  storageWarning = false
  return hosts.map((profile) => {
    const { deviceToken: _token, ...metadata } = profile
    return { ...metadata, credentialStatus: 'ready', profile }
  })
}

export function recordHostOpened(id) {
  lastHosts = null
  void preferences.setItem(lastOpenedKey(id), String(Date.now())).catch(() => {})
}

export function updateHostDescriptor(id, descriptor) {
  lastHosts = null
  descriptors.set(id, descriptor)
}

// Select the slot inside the queue so re-pairing and removal cannot overwrite another computer.
function mutate(operation) {
  lastHosts = null
  const result = pending.then(readComputers).then(operation)
  pending = result.catch(() => {})
  return result
}
function write({ slot, ...item }) {
  return shell.pairing(slot, 'save', JSON.stringify(item))
}

function computerForKey(computers, key) {
  return computers.find((item) => key === hostDeviceKeyStorageKey(idOf(item)))
}

export async function readPairingKeychainItem(key) {
  await pending
  const item = computerForKey(await readComputers(), key)
  return item?.deviceKey ? JSON.stringify(item.deviceKey) : null
}

export async function writePairingKeychainItem() {
  throw new Error('Save the device key together with its pairing')
}

export function deletePairingKeychainItem(key) {
  return mutate((computers) => {
    const item = computerForKey(computers, key)
    if (item?.deviceKey) {
      return write({ ...item, deviceKey: undefined })
    }
  })
}

export function scrubMigratedHostDeviceToken(id, deviceId) {
  return mutate((computers) => {
    const item = computers.find((c) => idOf(c) === id)
    if (item?.deviceKey?.deviceId !== deviceId || isMigratedDeviceToken(item.offer.deviceToken)) {
      return
    }
    return write({
      ...item,
      offer: { ...item.offer, deviceToken: migratedDeviceTokenFor(deviceId) }
    })
  }).catch(() => {})
}

export function rememberComputer({ name, offer, registeredKey }) {
  return mutate(async (computers) => {
    const previous = computers.find((item) => item.offer.publicKeyB64 === offer.publicKeyB64)
    const slot =
      previous?.slot ??
      Array.from({ length: slots }, (_, i) => i).find((i) => !computers.some((c) => c.slot === i))
    if (slot === undefined) {
      return false
    }
    await write({
      slot,
      name: previous?.personalName ?? name,
      lastKnownMachineName: name,
      personalName: previous?.personalName,
      lastConnected: Date.now(),
      deviceKey: registeredKey ? { v: 1, state: 'active', ...registeredKey } : undefined,
      offer: directOffer(offer)
    })
    evictHostDeviceKeyCache(deriveHostCacheKey(offer.publicKeyB64))
    return true
  })
}

export function updateHostNameAndEndpoint(id, changes) {
  return mutate((computers) => {
    const item = computers.find((c) => idOf(c) === id)
    if (!item) {
      throw new Error('Unknown computer')
    }
    const profile = profileOf(item)
    const updated =
      changes.personalName === undefined
        ? profile
        : withPersonalName(profile, changes.personalName, computers)
    return write({
      ...item,
      name: updated.name,
      personalName: updated.personalName,
      lastKnownMachineName: updated.lastKnownMachineName,
      offer: directOffer({ ...item.offer, endpoint: changes.endpoint ?? profile.endpoint })
    })
  })
}
export function removeHost(id) {
  return mutate(async (computers) => {
    const item = computers.find((c) => idOf(c) === id)
    if (item) {
      await shell.pairing(item.slot, 'remove', '')
    }
    descriptors.delete(id)
    evictHostDeviceKeyCache(id)
    await preferences.removeItem(lastOpenedKey(id)).catch(() => {})
  })
}
