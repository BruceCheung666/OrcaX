import AsyncStorage from '@react-native-async-storage/async-storage'
import { multiGetAsyncStorage } from '../storage/async-storage-batch'
import { STORED_HOST_PROFILES_STORAGE_KEY } from '../host-catalog/host-metadata-store'
import { deletePairingKeychainItem } from './pairing-keychain'

const RETIRED = 'orca:cloudCredentialsRetired:v1'
const OVERLAYS = 'orca:mobile-relay:host-overlays:v2'
const JOURNAL = 'orca:mobile-relay:pairing-journal:v1'
const SHARES = 'orca:shared-agents:v1'

function ids(raw: string | null | undefined, field: string): string[] {
  let rows: unknown
  try {
    rows = JSON.parse(raw ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(rows)) {
    return []
  }
  return rows.flatMap((row) => {
    const id: unknown = row?.[field]
    return typeof id === 'string' && /^[A-Za-z0-9._-]+$/.test(id) ? [id] : []
  })
}

// Direct credentials live under separate keys. Retry interrupted cleanup on the next launch.
export async function retireCloudCredentials(): Promise<void> {
  if (await AsyncStorage.getItem(RETIRED)) {
    return
  }
  const [hosts, overlays, shares] = await multiGetAsyncStorage([
    STORED_HOST_PROFILES_STORAGE_KEY,
    OVERLAYS,
    SHARES
  ])
  await deletePairingKeychainItem('orca.mobile-relay.pairing-journal.v1')
  for (const id of new Set([...ids(hosts, 'id'), ...ids(overlays, 'hostId')])) {
    await deletePairingKeychainItem('orca.mobile-relay.credentials.' + id)
    await deletePairingKeychainItem('orca.mobile-relay.direct-upgrade.' + id)
  }
  for (const id of ids(shares, 'shareId')) {
    await deletePairingKeychainItem('orca.shared-agent.' + id)
  }
  // Old share records may contain unsent drafts. Only their keychain credentials are retired.
  await AsyncStorage.multiRemove([OVERLAYS, JOURNAL])
  await AsyncStorage.setItem(RETIRED, '1')
}
