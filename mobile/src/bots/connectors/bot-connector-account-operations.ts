import * as z from 'zod'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../transport/rpc/rpc-operation-result-reader'

function operation<
  Method extends
    | 'google.bot.set'
    | 'bots.googleSetup.start'
    | 'google.client.import'
    | 'google.client.export'
    | 'google.default.set'
    | 'google.disconnect'
    | 'google.signIn.start'
    | 'google.signIn.wait'
    | 'google.signIn.cancel'
    | 'google.finishSignIn',
  Value extends z.ZodType
>(method: Method, read: Value) {
  return bindDeferredRpcOperation(
    defineRpcOperation({
      name: method,
      method,
      acceptance: 'require-result-or-throw-message',
      barrier: 'after-caller-barrier',
      read: rpcResultVariant(method, read)
    })
  )
}

export const googleBotSet = operation('google.bot.set', z.unknown())

/** Starts Google's setup in the bot's chat, where its cards carry on. */
export const googleSetupStart = operation('bots.googleSetup.start', z.unknown())

/** Adds the team's Google app file to the host. */
export const googleClientImport = operation('google.client.import', z.unknown())

/** The team's Google app file, for Share setup. */
export const googleClientExport = operation(
  'google.client.export',
  z.looseObject({ file: z.string() })
)
export const googleDefaultSet = operation('google.default.set', z.unknown())
export const googleDisconnect = operation('google.disconnect', z.unknown())

/** A Google sign-in on the host: `prompt` once it has Google's page; it ends signedIn, failed or cancelled. */
const GoogleSignInStatus = z.looseObject({
  flowId: z.string(),
  revision: z.number(),
  phase: z.string(),
  prompt: z
    .looseObject({ authorizeUrl: z.string(), redirectUri: z.string().optional() })
    .optional(),
  error: z.string().optional(),
  // An older or newer host may send neither or a shape this phone doesn't know: keep the status.
  errorCode: z.string().optional().catch(undefined),
  errorParams: z.record(z.string(), z.string()).optional().catch(undefined)
})
export const googleSignInStart = operation('google.signIn.start', GoogleSignInStatus)
export const googleSignInWait = operation('google.signIn.wait', GoogleSignInStatus)
export const googleSignInCancel = operation('google.signIn.cancel', z.unknown())
/** The address this phone's browser ended on, for a sign-in nothing could show in Orca's browser. */
export const googleFinishSignIn = operation('google.finishSignIn', GoogleSignInStatus)
