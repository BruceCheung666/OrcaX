import { readHostDeviceKey } from '../host-credentials/host-device-key-store'
import { readHostDeviceToken } from '../host-credentials/host-device-token-store'
import { joinHostCatalogCredentials } from './host-catalog-credential-join'
import type { HostListSnapshot } from './host-list-load-sharing'
import { loadStoredHostProfiles } from './host-metadata-store'

export async function loadHostListSnapshotData(args: {
  tokenCache: Map<string, string>
  getRevision: () => number
}): Promise<HostListSnapshot> {
  const storedHosts = await loadStoredHostProfiles()
  if (!storedHosts?.length) {
    return { catalog: [], profiles: [] }
  }
  // Overlap device-key cache warm-up with token reads instead of running a second sequential keychain wave.
  const deviceKeyWarmups = new Map(
    storedHosts.map(({ id }) => [id, readHostDeviceKey(id).catch(() => null)])
  )
  const joined = await joinHostCatalogCredentials({
    storedHosts,
    tokenCache: args.tokenCache,
    readToken: readHostDeviceToken,
    getRevision: args.getRevision
  })
  // Wait for every connectable profile's key read so immediate socket opens (including un-scrubbed keys) sign synchronously.
  const profileKeyWarmups = joined.profiles.flatMap(({ id }) => {
    const warmup = deviceKeyWarmups.get(id)
    return warmup ? [warmup] : []
  })
  if (profileKeyWarmups.length > 0) {
    await Promise.all(profileKeyWarmups)
  }
  return joined
}
