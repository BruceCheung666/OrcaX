import { readSavedRuntimeEnvironmentIds } from './runtime-environment-saved-ids'

export function readKnownRuntimeHostIds(userDataPath: string): Promise<ReadonlySet<string> | null> {
  return readSavedRuntimeEnvironmentIds(userDataPath, { requireStoreFile: false })
}
