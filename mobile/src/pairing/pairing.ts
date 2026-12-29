import { orcaxServices } from '../../../src/shared/app-lifecycle/identity/orcax-services'
import { hasAppLinkPrefix } from '../../../src/shared/app-lifecycle/identity/app-links'
import { extractPairingCodeFromUrl } from '../../../src/shared/remote-runtime/pairing/mobile-pairing-url'
import {
  PairingOfferSchema,
  type PairingOffer
} from '../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import { normalizePairingBase64 } from '../../../src/shared/remote-runtime/pairing/mobile-pairing-base64'
import { PAIRING_INPUT_MAX_CHARACTERS } from '../../../src/shared/remote-runtime/pairing/mobile-pairing-protocol-limits'

export { extractPairingCodeFromUrl }

export type { PairingOffer }

export function readDirectPairingOffer(input: unknown): PairingOffer {
  // Older QR codes can include an expired cloud invite alongside a usable direct address.
  if (orcaxServices.publicRelay) {
    return PairingOfferSchema.parse(input)
  }
  if (input && typeof input === 'object' && 'relay' in input) {
    const { relay: _unused, ...direct } = input
    input = direct
  }
  const offer = PairingOfferSchema.parse(input)
  const address = /^wss?:\/\/(?:\[[\da-f:.]+\]|[^\\/:?#@\s]+)(?::(\d+))?(?:[/?][^\\#\s]*)?$/i.exec(
    offer.endpoint
  )
  if (
    !address ||
    (address[1] !== undefined && !(Number(address[1]) >= 1 && Number(address[1]) <= 65535))
  ) {
    throw new Error('Expected a direct WebSocket address')
  }
  return offer
}

export function decodePairingUrl(url: string): PairingOffer | null {
  try {
    const code = extractPairingCodeFromUrl(url)
    if (!code) {
      return null
    }
    return decodePairingBase64(code)
  } catch {
    return null
  }
}

export function parsePairingCode(input: string): PairingOffer | null {
  if (input.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const trimmed = input.trim()
  if (!trimmed) {
    return null
  }
  try {
    if (hasAppLinkPrefix(trimmed)) {
      return decodePairingUrl(trimmed)
    }
    return decodePairingBase64(trimmed)
  } catch {
    return null
  }
}

function decodePairingBase64(base64url: string): PairingOffer {
  // Restore desktop-stripped QR padding for runtimes that reject unpadded atob input.
  const bytes = Uint8Array.from(atob(normalizePairingBase64(base64url)), (character) =>
    character.charCodeAt(0)
  )
  return readDirectPairingOffer(JSON.parse(new TextDecoder().decode(bytes)))
}
