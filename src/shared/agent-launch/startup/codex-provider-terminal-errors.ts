export const codexTerminalErrorMessages = {
  startFailed: 'Unable to start the isolated Codex terminal.',
  invalidLaunch: 'Invalid Third-party Codex terminal launch.',
  differentProvider: 'The running terminal belongs to a different Codex provider.',
  resumeDenied: 'The saved Third-party Codex session cannot be safely resumed.',
  unsupportedHost: 'Launch Third-party Codex on a host with Codex provider support.',
  pluginOverride: 'Plugins cannot change a Third-party Codex launch.',
  isolationUnavailable: 'This terminal host cannot isolate a Third-party Codex launch.',
  directLaunchRequired: 'Third-party Codex needs a direct terminal launch on its execution host.',
  missingExecutable: 'Install Codex on the execution host and use its configured executable.',
  unsupportedExecutable: 'Install a native Codex executable or a supported Node.js shim.',
  isolationCheckFailed: 'Unable to verify Codex terminal isolation on this host.',
  unsafeCommand: 'Use the Codex executable and supported terminal options for Third-party Codex.',
  sessionMismatch: 'The Codex command does not match the saved session.',
  bindingMismatch: 'The saved Codex provider does not match this terminal.',
  missingBinding: 'This terminal requires its original Codex provider.',
  unexpectedBinding: 'Only Third-party Codex accepts a Codex provider.',
  invalidServiceTier: 'Invalid service tier preference',
  invalidBinding: 'Invalid Codex provider binding'
}

export class CodexProviderTerminalError extends Error {
  readonly i18nKey: string

  constructor(code: keyof typeof codexTerminalErrorMessages) {
    super(codexTerminalErrorMessages[code])
    this.name = 'CodexProviderTerminalError'
    this.i18nKey = `codexProviders.terminal.${code}`
  }
}
