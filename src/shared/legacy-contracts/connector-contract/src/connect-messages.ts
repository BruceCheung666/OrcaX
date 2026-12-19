import { z } from 'zod'
import { lazyZodSchema } from '../../../schema/lazy-zod-schema'

// The sources a person connects in one browser trip, each at `${CONNECTOR_PATHS[source]}/connect`.
export const CONNECTOR_CONNECT_SOURCES = ['linear', 'github', 'slack', 'discord'] as const
export type ConnectorConnectSource = (typeof CONNECTOR_CONNECT_SOURCES)[number]

// 32 random bytes, base64url: the loopback's nonce, and the one-time result code.
export const CONNECTOR_CONNECT_CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/
const Code = lazyZodSchema(() => z.string().regex(CONNECTOR_CONNECT_CODE_PATTERN))
// An X25519 public key, raw and base64url.
export const CONNECT_LOGIN_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/

// POST `${linear|github|slack|discord}/connect`: starts a trip for the signed-in account; a new start voids the
// account's earlier one. The loopback is given whole or not at all. switchAccount asks the service to
// offer its account picker again ("Not you?"). loginKey (Linear): the Mac also wants the person's
// read,write login, sealed to this X25519 key; without it the trip only
// identifies them. addAccess (GitHub): the trip adds access, so after the sign-in it goes on to
// GitHub's install page unless the login reaches `workspace` (an org or user login); with none named
// it always does. A cloud older than it ignores it.
export const ConnectorConnectStartRequestSchema = lazyZodSchema(() =>
  z
    .object({
      v: z.literal(1),
      loopbackPort: z.number().int().min(1024).max(65_535).optional(),
      loopbackNonce: Code.optional(),
      switchAccount: z.literal(true).optional(),
      loginKey: z.string().regex(CONNECT_LOGIN_KEY_PATTERN).optional(),
      // A GitHub login; the cloud checks its shape (GITHUB_LOGIN_PATTERN).
      addAccess: z.object({ workspace: z.string().min(1).max(39).optional() }).optional()
    })
    .refine((start) => (start.loopbackPort === undefined) === (start.loopbackNonce === undefined), {
      message: 'loopbackPort and loopbackNonce go together'
    })
)
export const ConnectorConnectStartSchema = lazyZodSchema(() =>
  z.object({ authorizeUrl: z.string().url() })
)

// What the trip did about installing Orca where the person works: installed (now or already),
// needs_admin (Linear: they can't install it; a workspace admin can), requested (GitHub: an
// organization owner has to approve), none (not installed: the install was cancelled or failed).
export const CONNECTOR_CONNECT_INSTALL_OUTCOMES = [
  'installed',
  'needs_admin',
  'requested',
  'none'
] as const

// POST `${linear|github|slack|discord}/connect/redeem` {v:1, result}: links the account to whom the trip proved,
// spending the code. Only the account that started the trip may redeem it.
export const ConnectorConnectRedeemRequestSchema = lazyZodSchema(() =>
  z.object({ v: z.literal(1), result: Code })
)

export const ConnectorConnectRedeemSchema = lazyZodSchema(() =>
  z.object({
    // The service's own record of the person: its id, display name, handle (GitHub login, Linear
    // display name) and, where it has one, email. Shown as "Signed in as …" with "Not you?".
    identity: z.object({
      userId: z.string().min(1),
      name: z.string(),
      handle: z.string(),
      email: z.string().optional()
    }),
    // Linear and Slack: the workspace (Slack: the team) the person signed in to; a Linear one's label
    // always includes linear.app/<urlKey>.
    workspace: z.object({ id: z.string().min(1), name: z.string(), urlKey: z.string() }).optional(),
    install: z.enum(CONNECTOR_CONNECT_INSTALL_OUTCOMES),
    // Linear, for a start that sent loginKey: the person's login sealed to it.
    sealedLogin: z.string().min(1).optional()
  })
)

export type ConnectorConnectStartRequest = z.infer<typeof ConnectorConnectStartRequestSchema>
export type ConnectorConnectStart = z.infer<typeof ConnectorConnectStartSchema>
export type ConnectorConnectRedeemRequest = z.infer<typeof ConnectorConnectRedeemRequestSchema>
export type ConnectorConnectRedeem = z.infer<typeof ConnectorConnectRedeemSchema>
export type ConnectorConnectInstallOutcome = (typeof CONNECTOR_CONNECT_INSTALL_OUTCOMES)[number]
