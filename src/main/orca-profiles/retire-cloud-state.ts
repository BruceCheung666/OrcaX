import { lstatSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { writeDurableSecureJsonFile } from '../../shared/secure-storage/secure-file'
import { getOrcaProfileIndexPath, getOrcaProfilesDirectory } from './profile-storage-paths'

function bestEffort(work: () => void): void {
  try {
    work()
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code !== 'ENOENT') {
      console.warn('[profiles] Could not retire legacy cloud state', code)
    }
  }
}

function unlinkFile(path: string): void {
  bestEffort(() => unlinkSync(path))
}

function cleanProfileIndex(path: string): void {
  if (!lstatSync(path).isFile()) {
    return
  }
  const raw: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!raw || typeof raw !== 'object' || !('profiles' in raw) || !Array.isArray(raw.profiles)) {
    return
  }
  let changed = false
  for (const profile of raw.profiles) {
    if (
      profile &&
      typeof profile === 'object' &&
      ('cloud' in profile || profile.kind === 'cloud-linked')
    ) {
      delete profile.cloud
      profile.kind = 'local'
      changed = true
    }
  }
  if (changed) {
    writeDurableSecureJsonFile(path, raw)
  }
}

function cleanProfile(directory: string): void {
  for (const file of [
    'account-session.json.enc',
    'artifact-cloud-cleanup.json',
    'artifact-shares.json'
  ]) {
    unlinkFile(join(directory, file))
  }
  const intents = join(directory, 'artifact-create-intents')
  bestEffort(() => {
    if (lstatSync(intents).isDirectory()) {
      for (const name of readdirSync(intents)) {
        if (/^[0-9a-f]{64}\.json$/.test(name)) {
          unlinkFile(join(intents, name))
        }
      }
    }
  })
}

/** Never follow a profile symlink or derive a deletion path from untrusted index data. */
export function retireCloudState(userDataPath: string): void {
  const index = getOrcaProfileIndexPath(userDataPath)
  bestEffort(() => cleanProfileIndex(index))
  bestEffort(() => cleanProfileIndex(`${index}.bak`))
  for (const name of [
    'connector-host-key.json',
    'connector-turn-outbox.json',
    'webhook-host.json',
    'webhook-host-newer-agents.json',
    'shared-bot-hosts.json',
    'bot-share-devices.json',
    'bot-share-devices.json.next',
    'bot-share-phone-credential-outbox.json',
    'bot-share-picks.json',
    'mobile-relay-revoke-outbox.json',
    'orca-relay-region-preference.json'
  ]) {
    unlinkFile(join(userDataPath, name))
  }
  const profiles = getOrcaProfilesDirectory(userDataPath)
  bestEffort(() => {
    if (lstatSync(profiles).isDirectory()) {
      for (const entry of readdirSync(profiles, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          cleanProfile(join(profiles, entry.name))
        }
      }
    }
  })
}
