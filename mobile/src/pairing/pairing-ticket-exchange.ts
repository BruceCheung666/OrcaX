import { randomSecureBytes } from '../platform/random-secure-bytes'
import * as z from 'zod'
import {
  EXCHANGE_PAIRING_TICKET_METHOD,
  PAIRING_TICKET_EXCHANGE_RUNTIME_CAPABILITY
} from '../../../src/shared/remote-runtime/pairing/ticket-exchange-capability'
import type { HostStatusReply } from '../transport/hosts/host-status-reply-schema'
import type { UnvalidatedRpcRequestPort } from '../transport/rpc/unvalidated-rpc-request-port'
import type { RegistrationLogger } from './mobile-device-key-registration'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

export const pairingTicketExchange = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'pairing.exchange-ticket',
    method: EXCHANGE_PAIRING_TICKET_METHOD,
    acceptance: 'require-result-or-throw',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('ticket-exchanged', z.object({ deviceId: z.string().min(1) }))
  })
)

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Swap the scanned pairing code for a token generated on this phone, so the code shown on the
 * desktop stops working once this phone signs in with its own token. The desktop keeps
 * accepting the scanned code until then, so every failure here just keeps today's behaviour.
 */
export async function exchangePairingTicket(args: {
  client: UnvalidatedRpcRequestPort
  status: HostStatusReply | null
  ticket: string
  log: RegistrationLogger
  randomBytes?: (length: number) => Uint8Array
}): Promise<string> {
  if (!args.status?.capabilities?.includes(PAIRING_TICKET_EXCHANGE_RUNTIME_CAPABILITY)) {
    return args.ticket
  }
  const deviceToken = toHex((args.randomBytes ?? randomSecureBytes)(24))
  try {
    pairingTicketExchange.interpret(
      await pairingTicketExchange.request(args.client, { deviceToken })
    )
    args.log('info', 'Pairing code exchanged for a token held only by this phone')
    return deviceToken
  } catch (error) {
    args.log(
      'info',
      'Keeping the scanned pairing code',
      error instanceof Error ? error.message : String(error)
    )
    return args.ticket
  }
}
