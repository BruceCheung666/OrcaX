import { validAiVaultProviderBinding } from '../../../../../../shared/ai-vault/contracts/ai-vault-provider-binding'
import {
  isAiVaultAgent,
  type AiVaultAgent
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import { sliceAtCodeUnitLimit } from '../../../../../../shared/text/surrogate-safe-text-slice'

const TITLE_MAX_LENGTH = 200

export type TerminalSessionNameEntry = {
  title: string
  agent: AiVaultAgent
  codexProviderId?: string
  /** The tab whose name this is; only that tab's clear forgets it. */
  tabId: string
  savedAt: number
  /** Last time a tab took this name; eviction keeps recently used names. Older entries omit it. */
  usedAt?: number
}

export function terminalSessionNameKey(
  executionHostId: string,
  sessionId: string,
  codexProviderId?: string
): string {
  return codexProviderId
    ? `${executionHostId}\0codex-third-party:${codexProviderId}\0${sessionId}`
    : `${executionHostId}\0${sessionId}`
}

// eslint-disable-next-line no-control-regex -- strip control characters from stored names
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]+/g

/** One spelling for stored and compared names, so an unchanged name never rewrites storage. */
export function normalizeTerminalSessionName(title: string | null | undefined): string {
  const name = (title ?? '').replace(CONTROL_CHARACTERS, ' ').trim()
  return sliceAtCodeUnitLimit(name, TITLE_MAX_LENGTH).trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validEntry(key: string, record: unknown): TerminalSessionNameEntry | null {
  const separator = key.indexOf('\0')
  if (separator <= 0 || separator === key.length - 1 || !isRecord(record)) {
    return null
  }
  const codexProviderId =
    typeof record.codexProviderId === 'string' ? record.codexProviderId : undefined
  const title = typeof record.title === 'string' ? normalizeTerminalSessionName(record.title) : ''
  if (
    !title ||
    !isAiVaultAgent(record.agent) ||
    !validAiVaultProviderBinding(record.agent, record.codexProviderId) ||
    key !==
      terminalSessionNameKey(
        key.slice(0, separator),
        key.slice(key.lastIndexOf('\0') + 1),
        codexProviderId
      ) ||
    typeof record.tabId !== 'string' ||
    !record.tabId ||
    typeof record.savedAt !== 'number' ||
    !Number.isFinite(record.savedAt)
  ) {
    return null
  }
  return {
    title,
    agent: record.agent,
    ...(codexProviderId ? { codexProviderId } : {}),
    tabId: record.tabId,
    savedAt: record.savedAt,
    ...(typeof record.usedAt === 'number' && Number.isFinite(record.usedAt)
      ? { usedAt: record.usedAt }
      : {})
  }
}

export function parseTerminalSessionNames(
  raw: string | null
): Map<string, TerminalSessionNameEntry> {
  const next = new Map<string, TerminalSessionNameEntry>()
  if (!raw) {
    return next
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return next
  }
  if (!isRecord(parsed)) {
    return next
  }
  for (const [key, value] of Object.entries(parsed)) {
    const entry = validEntry(key, value)
    if (entry) {
      next.set(key, entry)
    }
  }
  return next
}
