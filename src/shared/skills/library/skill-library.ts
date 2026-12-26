import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import type { SkillDiscoveryResult } from '../discovery/skills'

export const LibraryIds = lazyZodSchema(() => z.array(z.string().uuid()).max(512))
const scopeId = () => z.string().min(1).max(8192)
export const LibraryScope = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('global') }),
    z.strictObject({
      kind: z.literal('project'),
      repoId: scopeId(),
      selectionOnly: z.boolean().optional()
    }),
    z.strictObject({
      kind: z.literal('group'),
      groupId: scopeId(),
      selectionOnly: z.boolean().optional()
    }),
    z.strictObject({
      kind: z.literal('workspace'),
      workspaceId: scopeId(),
      instanceId: scopeId().optional()
    })
  ])
)
export type LibraryScope = z.infer<typeof LibraryScope>
export const LibrarySource = lazyZodSchema(() =>
  z.strictObject({
    kind: z.enum(['directory', 'git']),
    location: z.string().trim().min(1).max(4096)
  })
)
export type LibrarySource = z.infer<typeof LibrarySource>
export const LibraryEntry = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    revision: z.string().uuid(),
    name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    description: z.string().max(4096),
    source: LibrarySource,
    commit: z.string().optional(),
    relativePath: z.string(),
    digest: z.string().regex(/^[a-f0-9]{64}$/)
  })
)
export type LibraryEntry = z.infer<typeof LibraryEntry>
export type LibraryCandidate = Omit<LibraryEntry, 'id' | 'revision'> & {
  files: string[]
  markdown: string
  previous?: LibraryEntry
}
export type LibraryView = {
  entries: LibraryEntry[]
  selected: string[]
  defaults: string[]
  automatic: SkillDiscoveryResult
  projectRoots: string[]
  usage: Record<string, { projects: number; workspaces: number }>
}
export const LibraryPreview = lazyZodSchema(() =>
  z.strictObject({
    source: LibrarySource,
    updateId: z.string().uuid().optional()
  })
)
export const LibraryImport = lazyZodSchema(() =>
  z.strictObject({
    source: LibrarySource,
    commit: z
      .string()
      .regex(/^[0-9a-f]{40}$/)
      .optional(),
    choices: z
      .array(
        z.strictObject({
          name: z.string().min(1).max(64),
          relativePath: z.string().max(1024),
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          previousRevision: z.string().uuid().optional()
        })
      )
      .min(1)
      .max(128)
  })
)
export type LibraryImport = z.infer<typeof LibraryImport>
export const LibrarySelection = lazyZodSchema(() =>
  z.strictObject({
    scope: LibraryScope,
    ids: LibraryIds,
    previous: LibraryIds
  })
)
export const LibraryRemoval = lazyZodSchema(() =>
  z.strictObject({
    id: z.string().uuid(),
    revision: z.string().uuid()
  })
)
