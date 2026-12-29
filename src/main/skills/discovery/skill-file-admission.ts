import { lstat, open, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDefinitiveAbsence } from '#shared/errors/definitive-filesystem-absence'
import { declaredSkillMetadata } from '#shared/skills/discovery/skill-metadata'
import type { LinkedProjectSkill } from '../../native-chat/native-chat-skill-roots'

const MAX_SKILL_FILE_BYTES = 256 * 1024

/** An admitted skill, with the real folder its link in Orca's folder points to. */
export type ScannedSkill = LinkedProjectSkill & { folder: string }

/** A file's text, up to the cap; null when it can't be read. */
export async function readCapped(path: string, onUnreadable?: () => void): Promise<string | null> {
  try {
    const file = await open(path, 'r')
    try {
      const buffer = Buffer.alloc(Math.min((await file.stat()).size, MAX_SKILL_FILE_BYTES))
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
      return buffer.toString('utf8', 0, bytesRead)
    } finally {
      await file.close()
    }
  } catch (error) {
    if (!isDefinitiveAbsence(error)) {
      onUnreadable?.()
    }
    return null
  }
}

/** A skill folder (team setup scripts link them in) holding a real SKILL.md that declares its name
 *  and description. A SKILL.md that is itself a link could be any file, so it never counts. */
export async function admittedSkill(
  skillFile: string,
  onUnreadable?: () => void
): Promise<ScannedSkill | null> {
  const entry = await lstat(skillFile).catch((error: unknown) => {
    if (!isDefinitiveAbsence(error)) {
      onUnreadable?.()
    }
    return null
  })
  if (!entry?.isFile()) {
    return null
  }
  const folder = await realpath(dirname(skillFile)).catch((error: unknown) => {
    if (!isDefinitiveAbsence(error)) {
      onUnreadable?.()
    }
    return null
  })
  const text = folder ? await readCapped(join(folder, 'SKILL.md'), onUnreadable) : null
  const declared = text === null ? null : declaredSkillMetadata(text)
  if (!folder || !declared) {
    return null
  }
  const oneLine = (value: string): string => value.replace(/\s+/g, ' ').trim()
  return {
    name: oneLine(declared.name),
    description: oneLine(declared.description),
    skillFile: join(folder, 'SKILL.md'),
    folder,
    ...(declared.manualOnly ? { manualOnly: true as const } : {})
  }
}
