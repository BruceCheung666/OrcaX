import { CodexProviderTerminalError } from './codex-provider-terminal-errors'
import { isCodexProviderId } from '../../agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../catalog/agent-destination'

export function codexProviderRecordingMatches(
  agent: unknown,
  id: string | undefined,
  recorded: string | undefined
): boolean {
  return agent === THIRD_PARTY_CODEX
    ? isCodexProviderId(id) && recorded === id
    : id === undefined && recorded === undefined
}

/** A viewer can attach without a launch intent. Daemon attach-only requests carry just the ID. */
export function assertCodexProviderAttachment(
  requested: { launchAgent?: unknown; codexProviderId?: string } | undefined,
  recorded: string | undefined
): void {
  if (requested?.launchAgent === undefined && requested?.codexProviderId === undefined) {
    return
  }
  if (
    !codexProviderRecordingMatches(
      requested.launchAgent ?? THIRD_PARTY_CODEX,
      requested.codexProviderId,
      recorded
    )
  ) {
    throw new CodexProviderTerminalError('differentProvider')
  }
}

/** Provider-owned PTYs must attest the same destination before the viewer submits a prompt. */
export function assertCodexProviderReceipt(expected: string | undefined, terminal: object): void {
  if (
    expected &&
    (!('launchAgent' in terminal) ||
      terminal.launchAgent !== THIRD_PARTY_CODEX ||
      !('codexProviderId' in terminal) ||
      terminal.codexProviderId !== expected)
  ) {
    throw new Error('terminal_create_identity_conflict')
  }
}

/** Saved launches may have two copies in transit. Never infer a missing binding from host defaults. */
export function pinnedCodexProviderId(
  agent: unknown,
  id: string | undefined,
  recorded?: string,
  ...additional: (string | undefined)[]
): string | undefined {
  const target = id ?? recorded ?? additional.find((value) => value !== undefined)
  if ([id, recorded, ...additional].some((value) => value !== undefined && value !== target)) {
    throw new CodexProviderTerminalError('bindingMismatch')
  }
  if (agent === THIRD_PARTY_CODEX) {
    if (!isCodexProviderId(target)) {
      throw new CodexProviderTerminalError('missingBinding')
    }
    return target
  }
  if (target !== undefined) {
    throw new CodexProviderTerminalError('unexpectedBinding')
  }
  return undefined
}
