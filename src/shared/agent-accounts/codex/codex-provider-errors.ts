export const codexProviderErrorMessages = {
  saveUnavailable: 'The execution host cannot save provider settings.',
  stale: 'This provider changed on the execution host. Reload its settings.',
  invalidUrl:
    'Use an HTTPS API base URL or an HTTP loopback URL without credentials, query parameters or fragments.',
  invalidId: 'Invalid Codex provider ID.',
  invalidKeyEnv: 'Use a dedicated environment variable for this provider’s API key.',
  invalidSettings: 'Invalid Codex provider settings.',
  invalidName: 'Enter a Codex provider name of up to 64 characters.',
  invalidModels: 'Enter valid, unique Codex model IDs.',
  invalidCapabilities: 'Invalid Codex model capabilities.',
  invalidList: 'Invalid Codex provider list.',
  duplicate: 'Codex provider IDs and names must be unique.',
  addressChanged: 'Create a new Codex provider to use a different API base URL.',
  invalidDefault: 'Choose an enabled Codex provider as the default.',
  unavailable: 'The bound Codex provider is unavailable or disabled on this host.',
  modelUnavailable: 'The selected model is unavailable for this Codex provider.',
  invalidKey: 'Provide a valid API key on the Codex provider’s execution host.',
  keyConflict: 'Remove the API key environment variable before saving a key.',
  storeUnavailable:
    'Secure storage is unavailable on this host. Use an API key environment variable instead.',
  encryptFailed: 'The Codex provider API key could not be encrypted.',
  keyMissing: 'Save an API key for this Codex provider on its execution host.',
  decryptFailed: 'The saved Codex provider key could not be opened. Save it again on this host.',
  unsafeResponse: 'Unsafe Codex provider response.',
  relayUnavailable: 'Could not start the Codex provider connection on this host.',
  relayFailed: 'Codex provider request failed.',
  invalidRoot: 'Invalid OrcaX data directory.',
  unsafeDirectory: 'Unsafe Codex provider directory.',
  unsafeFile: 'Unsafe Codex provider file.',
  fileChanged: 'The Codex provider file changed while it was being read.',
  instructionsConflict:
    'The Codex provider has its own AGENTS.md. Keep a copy before changing instruction sharing.',
  instructionsChanged: 'The Codex provider instructions changed during launch. Try again.',
  unexpectedSkills: 'Unexpected files in the Codex provider’s shared skills directory.',
  unsafeSkills: 'Unexpected link in the Codex provider’s shared skills directory.',
  noModels: 'The Codex provider returned no usable model IDs.',
  keyRejected: 'The Codex provider rejected this API key.',
  requestRejected: 'The Codex provider refused the request. Check its API base URL and model.',
  invalidCatalog: 'The Codex provider returned an unreadable model list.',
  invalidModel: 'Choose a valid Codex provider model.',
  invalidResponse: 'The Codex provider did not return a valid Responses API result.',
  unreachable: 'Could not reach the Codex provider. Check its API base URL and connection.',
  redirected: 'The Codex provider redirected the request. Use the final API base URL.',
  unsafeHome: 'Unexpected credentials or linked data in the Codex provider directory.',
  unsafeConfig:
    'The managed Codex provider configuration is invalid or contains external integrations.',
  configChanged: 'The Codex provider configuration changed during launch. Try again.',
  invalidWorkspace: 'Invalid workspace path for Codex provider trust.'
}

export class CodexProviderError extends Error {
  readonly i18nKey: string

  constructor(code: keyof typeof codexProviderErrorMessages) {
    super(codexProviderErrorMessages[code])
    this.name = 'CodexProviderError'
    this.i18nKey = `codexProviders.errors.${code}`
  }
}
