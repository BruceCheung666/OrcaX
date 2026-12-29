import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../errors/definitive-filesystem-absence'
import { PROJECT_YAML, LEGACY_PROJECT_YAML } from './project-yaml-names'

// Only an absent primary file permits fallback. A malformed file or dangling link must not revive old hooks.
export async function projectYamlPath(directory: string): Promise<string> {
  const primary = join(directory, PROJECT_YAML)
  try {
    await lstat(primary)
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return join(directory, LEGACY_PROJECT_YAML)
    }
  }
  return primary
}
