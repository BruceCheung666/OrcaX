import { validAiVaultProviderBinding } from './ai-vault-provider-binding'
import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { AI_VAULT_AGENTS } from './ai-vault-types'

export const AiVaultChatForkSourceSchema = lazyZodSchema(() =>
  z
    .object({
      agent: z.enum(AI_VAULT_AGENTS),
      sourceAgent: z.enum(AI_VAULT_AGENTS),
      sessionId: z.string().min(1),
      filePath: z.string(),
      cwd: z.string().min(1).nullable(),
      codexProviderId: z.string().min(1).max(64).optional(),
      codexHome: z.string().min(1).nullable(),
      executionHostPlatform: z.enum([
        'aix',
        'android',
        'darwin',
        'freebsd',
        'haiku',
        'linux',
        'openbsd',
        'sunos',
        'win32',
        'cygwin',
        'netbsd'
      ])
    })
    .refine(
      (source) =>
        validAiVaultProviderBinding(source.agent, source.codexProviderId) &&
        validAiVaultProviderBinding(source.sourceAgent, source.codexProviderId) &&
        (source.agent !== 'codex-third-party' || source.codexHome === null)
    )
)
