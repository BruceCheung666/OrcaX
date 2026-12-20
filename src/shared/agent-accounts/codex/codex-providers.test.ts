import { expect, it } from 'vitest'
import {
  codexProviderBaseUrl,
  resolveCodexProvider,
  validateCodexProvidersSettings,
  type CodexProvider
} from './codex-providers'

const provider: CodexProvider = {
  id: 'alpha',
  name: 'One',
  enabled: true,
  baseUrl: 'https://provider.example/v1',
  model: 'default',
  models: []
}

it('never substitutes the host default for a stale, disabled or ambiguous binding', () => {
  const disabled = { ...provider, id: 'beta', name: 'Two', enabled: false }
  const settings = { codexProviders: [provider, disabled], defaultCodexProviderId: 'alpha' }
  expect(resolveCodexProvider(settings)?.id).toBe('alpha')
  expect(resolveCodexProvider(settings, 'beta')).toBeNull()
  expect(resolveCodexProvider(settings, 'stale')).toBeNull()
  expect(resolveCodexProvider({ codexProviders: [provider] })).toBeNull()
  for (const duplicate of [
    { ...disabled, id: 'alpha' },
    { ...disabled, name: 'ＯＮＥ' }
  ]) {
    expect(() =>
      validateCodexProvidersSettings({ codexProviders: [provider, duplicate] })
    ).toThrow()
  }
  expect(resolveCodexProvider({ codexProviders: [provider, provider] }, 'alpha')).toBeNull()
})

it('rejects address changes, credential injection and unrelated model capability rows', () => {
  expect(codexProviderBaseUrl('http://[::1]:8080/v1/')).toBe('http://[::1]:8080/v1')
  for (const address of [
    'http://provider.example/v1',
    'http://127.0.0.1.example/v1',
    'http://127.1/v1',
    'https://user:pass@provider.example/v1',
    'https://provider.example/v1?key=example',
    'https://provider.example/v1#fragment',
    'https://provider.example/../v1'
  ]) {
    expect(() => codexProviderBaseUrl(address)).toThrow()
  }
  const previous = { codexProviders: [provider] }
  for (const malformed of [
    { baseUrl: 'https://other.example/v1' },
    { apiKey: 'secret-alpha' },
    { apiKeyEnv: 'OPENAI_API_KEY' },
    { models: ['a\n-b'] },
    { modelCapabilities: [{ id: 'missing', efforts: ['high'] }] },
    { modelCapabilities: [{ id: 'default', efforts: ['low'], defaultEffort: 'high' }] }
  ]) {
    expect(() =>
      validateCodexProvidersSettings({ codexProviders: [{ ...provider, ...malformed }] }, previous)
    ).toThrow()
  }
})
