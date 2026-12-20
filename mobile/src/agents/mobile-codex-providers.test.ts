import { expect, it } from 'vitest'
import { mobileProviderSettings } from './mobile-codex-providers'

it('retains public choices without caching host credentials or unrecognized connection fields', () => {
  const settings = mobileProviderSettings({
    defaultCodexProviderId: 'west',
    codexProviders: [
      {
        id: 'west',
        name: 'West',
        enabled: true,
        baseUrl: 'https://example.invalid/private',
        model: 'chat',
        models: ['chat'],
        modelCapabilities: [{ id: 'chat', efforts: ['low'], auth: 'private' }],
        apiKeyEnv: 'PRIVATE_KEY',
        apiKey: 'private',
        headers: { Authorization: 'private' }
      }
    ]
  })
  expect(JSON.parse(JSON.stringify(settings))).toEqual({
    defaultCodexProviderId: 'west',
    codexProviders: [
      {
        id: 'west',
        name: 'West',
        enabled: true,
        baseUrl: '',
        model: 'chat',
        models: ['chat'],
        modelCapabilities: [{ id: 'chat', efforts: ['low'] }]
      }
    ]
  })
})
