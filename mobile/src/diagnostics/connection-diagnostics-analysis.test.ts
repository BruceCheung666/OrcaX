import { afterEach, describe, expect, it } from 'vitest'
import { activateMobileUiLocale } from '../i18n/mobile-i18n'
import { buildConnectionDiagnosticsReport } from './connection-diagnostics-report'
import { formatEndpoint, unreachableHostDetail } from './host-reachability'

afterEach(async () => {
  await activateMobileUiLocale('en')
})

describe('connection diagnostics localization', () => {
  it('keeps copied diagnostics reports in English while zh-Hant is active and preserves host-reachability English output', async () => {
    await activateMobileUiLocale('zh-Hant')

    const report = buildConnectionDiagnosticsReport({
      hostName: 'Mac',
      endpoint: 'not-a-url',
      state: 'connected',
      reconnectAttempts: 0,
      lastConnectedAt: null,
      platform: 'ios',
      appVersion: '1.0.0',
      entries: [],
      bridgeProtocolVersion: 1,
      nowMs: 0
    })
    expect(report).toContain('Endpoint: invalid endpoint')
    expect(report).toContain('Likely cause: Connection is healthy.')
    expect(report).toContain('Next step: No action needed.')

    expect(formatEndpoint('not-a-url')).toBe('invalid endpoint')
    await activateMobileUiLocale('en')
    expect(unreachableHostDetail('wss://100.64.0.1:443')).toBe(
      'Cannot reach 100.64.0.1 — check Tailscale'
    )
    expect(unreachableHostDetail('not-a-url')).toBe('Cannot reach invalid endpoint')
  })
})
