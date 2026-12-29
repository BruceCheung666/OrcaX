import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  isCodexProviderId,
  isCodexProviderModel,
  type CodexProvider,
  type CodexProviderModels,
  type CodexProvidersSettings,
  validateCodexProvider
} from '../../agent-accounts/codex/codex-providers'

function isProvider(value: unknown): value is CodexProvider {
  if (typeof value !== 'object' || !value || !('id' in value)) {
    return false
  }
  try {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the validator checks every field of this untrusted object.
    validateCodexProvider(value as CodexProvider)
    return true
  } catch {
    return false
  }
}

export const CodexProviderRequest = lazyZodSchema(() => {
  const id = z.string().refine(isCodexProviderId)
  const apiKey = z.string().min(1).max(8192).optional()
  const endpoint = {
    id,
    baseUrl: z.string().max(2048),
    apiKeyEnv: z.string().max(128).optional(),
    apiKey
  }
  return z.discriminatedUnion('type', [
    z
      .object({
        type: z.literal('save'),
        provider: z.custom<CodexProvider>(isProvider),
        apiKey,
        create: z.boolean(),
        makeDefault: z.boolean().optional()
      })
      .strict(),
    z.object({ type: z.literal('remove'), id }).strict(),
    z.object({ type: z.literal('default'), id: id.nullable() }).strict(),
    z.object({ type: z.literal('models'), ...endpoint }).strict(),
    z
      .object({
        type: z.literal('test'),
        ...endpoint,
        model: z.string().refine(isCodexProviderModel)
      })
      .strict(),
    z.object({ type: z.literal('directory'), id }).strict()
  ])
})

export type CodexProviderRequest = z.infer<typeof CodexProviderRequest>
export type CodexProviderReply = {
  settings?: CodexProvidersSettings
  imported?: CodexProviderModels
  directory?: string
}
