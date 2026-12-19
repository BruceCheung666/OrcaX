import { z } from 'zod'
import { lazyZodSchema } from '../../../schema/lazy-zod-schema'

export const ConnectLoginSchema = lazyZodSchema(() =>
  z.object({
    accessToken: z.string().min(1),
    refreshToken: z.string().min(1),
    // Epoch ms.
    expiresAt: z.number().positive(),
    // The app the login was issued to; a PKCE login refreshes with it alone.
    clientId: z.string().min(1)
  })
)
export type ConnectLogin = z.infer<typeof ConnectLoginSchema>
