import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isCodexProviderId, isCodexProviderModel } from '../../agent-accounts/codex/codex-providers'

export { workerCodexMessages } from './worker-codex-messages'

// Only these public fields can cross the pairing or appear in CLI output.
export const WorkerCodexProvidersResult = lazyZodSchema(() =>
  z.object({
    codexProviderId: z.string().refine(isCodexProviderId).optional(),
    providers: z.array(
      z.object({
        id: z.string().refine(isCodexProviderId),
        name: z
          .string()
          .min(1)
          .max(64)
          .regex(/^(?!sk-)[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+$/iu),
        model: z.string().refine(isCodexProviderModel),
        default: z.boolean()
      })
    )
  })
)

export type WorkerCodexProviders = z.infer<typeof WorkerCodexProvidersResult>
