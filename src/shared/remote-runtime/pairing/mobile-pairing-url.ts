import { hasAppLinkPrefix } from '../../app-lifecycle/identity/app-links'
import { PAIRING_INPUT_MAX_CHARACTERS } from './mobile-pairing-protocol-limits'

// Match the exact authority and path even on mobile runtimes without a full URL implementation.
export function extractPairingCodeFromUrl(url: string): string | null {
  if (url.length > PAIRING_INPUT_MAX_CHARACTERS) {
    return null
  }
  const trimmed = url.trim()
  if (!hasAppLinkPrefix(trimmed)) {
    return null
  }
  const address = trimmed.slice(trimmed.indexOf('://') + 3)
  const match = /^pair\/?(?:\?([^#]*))?(?:#(.*))?$/i.exec(address)
  if (!match) {
    return null
  }
  return new URLSearchParams(match[1] ?? '').get('code') || match[2] || null
}
