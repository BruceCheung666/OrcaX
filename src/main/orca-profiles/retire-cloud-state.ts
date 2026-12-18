import { lstat, readFile, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { stageCredentialFile } from '../credentials/credential-file-io'
import { fileStatSignature } from '../filesystem/file-stat-signature'
import { getOrcaProfileIndexPath, getOrcaProfilesDirectory } from './profile-storage-paths'

async function bestEffort(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined
    if (code !== 'ENOENT') {
      console.warn('[profiles] Could not retire legacy cloud state', code)
    }
  }
}

function unlinkFile(path: string): Promise<void> {
  return bestEffort(() => unlink(path))
}

async function cleanProfileIndex(path: string): Promise<void> {
  const original = await lstat(path, { bigint: true })
  if (!original.isFile()) {
    return
  }
  const raw: unknown = JSON.parse(await readFile(path, 'utf8'))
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
    await stageCredentialFile(path, JSON.stringify(raw, null, 2), {
      createDirectory: true,
      durable: true,
      shouldPublish: async () =>
        fileStatSignature(await lstat(path, { bigint: true })) === fileStatSignature(original)
    })
  }
}

async function cleanProfile(directory: string): Promise<void> {
  const files = ['account-session.json.enc', 'artifact-cloud-cleanup.json', 'artifact-shares.json']
  await Promise.all(files.map((file) => unlinkFile(join(directory, file))))
  const intents = join(directory, 'artifact-create-intents')
  await bestEffort(async () => {
    if ((await lstat(intents)).isDirectory()) {
      for (const name of await readdir(intents)) {
        if (/^[0-9a-f]{64}\.json$/.test(name)) {
          await unlinkFile(join(intents, name))
        }
      }
    }
  })
}

/** Never follow a profile symlink or derive a deletion path from untrusted index data. */
export async function retireCloudState(userDataPath: string): Promise<void> {
  const index = getOrcaProfileIndexPath(userDataPath)
  await bestEffort(() => cleanProfileIndex(index))
  await bestEffort(() => cleanProfileIndex(`${index}.bak`))
  const files = [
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
  ]
  await Promise.all(files.map((name) => unlinkFile(join(userDataPath, name))))
  const profiles = getOrcaProfilesDirectory(userDataPath)
  await bestEffort(async () => {
    if ((await lstat(profiles)).isDirectory()) {
      for (const entry of await readdir(profiles, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          await cleanProfile(join(profiles, entry.name))
        }
      }
    }
  })
}
