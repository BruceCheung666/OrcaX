import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { linkWithoutReplacing } from '../../filesystem/link-without-replacing'
import { recoverStaleHeldConfigs } from './agent-config-held-recovery'
import { serializeConfigAccess, withConfigHeldUnlocked } from './agent-config-file-write'

// Private provider files must never follow a leaf symlink or leave a backup of old settings.
export async function publishPrivateConfig(
  target: string,
  previous: string | null,
  next: string | null
): Promise<boolean> {
  return serializeConfigAccess(target, async () => {
    const publish = async () => {
      if (next === null) {
        return true
      }
      const temp = `${target}.${randomUUID()}.tmp`
      try {
        await writeFile(temp, next, { mode: 0o600, flag: 'wx', flush: true })
        return await linkWithoutReplacing(temp, target)
      } finally {
        await rm(temp, { force: true }).catch(() => {})
      }
    }
    if ((await recoverStaleHeldConfigs(target)).liveForeignHold) {
      return false
    }
    if (previous === null) {
      return next !== null && publish()
    }
    return withConfigHeldUnlocked(target, previous, publish)
  })
}
