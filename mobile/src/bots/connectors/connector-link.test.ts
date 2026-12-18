import { describe, expect, it, vi } from 'vitest'

vi.mock('../../platform/external-links/external-link', () => ({ openExternalLink: vi.fn() }))
import { connectorLinkTarget, GOOGLE_LINK_HOSTS } from './connector-link'

describe('connectorLinkTarget', () => {
  it('refuses non-https schemes and malformed URLs', () => {
    expect(connectorLinkTarget('http://google.com')).toBeNull()
    expect(connectorLinkTarget('javascript:alert(1)')).toBeNull()
    expect(connectorLinkTarget('intent://x#Intent;end')).toBeNull()
    expect(connectorLinkTarget('not a url')).toBeNull()
    expect(connectorLinkTarget('')).toBeNull()
  })

  it('refuses hosts outside the provider, including lookalikes and credentials', () => {
    expect(connectorLinkTarget('https://evil.example/', GOOGLE_LINK_HOSTS)).toBeNull()
    expect(connectorLinkTarget('https://google.com.evil.example/', GOOGLE_LINK_HOSTS)).toBeNull()
    expect(connectorLinkTarget('https://notgoogle.com/', GOOGLE_LINK_HOSTS)).toBeNull()
    expect(connectorLinkTarget('https://google.com@evil.example/', GOOGLE_LINK_HOSTS)).toBeNull()
    expect(connectorLinkTarget('https://user:pw@google.com/', GOOGLE_LINK_HOSTS)).toBeNull()
  })

  it('accepts https on the provider host and its subdomains', () => {
    expect(connectorLinkTarget('https://google.com/', GOOGLE_LINK_HOSTS)).toBe(
      'https://google.com/'
    )
    expect(connectorLinkTarget('https://console.cloud.google.com/apis', GOOGLE_LINK_HOSTS)).toBe(
      'https://console.cloud.google.com/apis'
    )
    expect(connectorLinkTarget('https://backend.composio.dev/connect?x=1')).toBe(
      'https://backend.composio.dev/connect?x=1'
    )
  })
})
