import { agentDestinationKey } from '../../agent-launch/catalog/agent-destination'
import { codexProviderRecordingMatches } from '../../agent-launch/startup/codex-provider-destination'
import {
  aiVaultAgentLabel,
  type AiVaultAgent,
  type AiVaultSessionTitleKind
} from './ai-vault-types'
import type { ExecutionHostId } from '../../execution-host/execution-host'

export const AI_VAULT_SESSION_TITLE_REQUEST_MAX_COUNT = 64

/** Shared fallback lets enrichment and resume seeding ignore scanner placeholder titles. */
export function generatedSessionTitle(agent: AiVaultAgent, sessionId: string): string {
  return `${aiVaultAgentLabel(agent)} ${sessionId.slice(0, 8)}`
}

export const AI_VAULT_TITLE_AGENTS = [
  'claude',
  'codex',
  'codex-third-party',
  'antigravity'
] as const satisfies readonly AiVaultAgent[]

export type AiVaultTitleAgent = (typeof AI_VAULT_TITLE_AGENTS)[number]

export type AiVaultSessionTitle = {
  agent: AiVaultTitleAgent
  sessionId: string
  codexProviderId?: string
  title: string
  /** Absent from older hosts and saved tabs: unclassified, ranked like a fallback. */
  kind?: AiVaultSessionTitleKind
}

/** A tab's provider title names only the pane running that session, not every pane in the tab. */
export function aiVaultTitleOfSession(
  title: AiVaultSessionTitle | null | undefined,
  agent: string | null | undefined,
  sessionId: string | undefined,
  codexProviderId?: string
): AiVaultSessionTitle | null {
  return title &&
    title.agent === agent &&
    title.sessionId === sessionId &&
    codexProviderRecordingMatches(agent, codexProviderId, title.codexProviderId)
    ? title
    : null
}

export type AiVaultSessionTitleRequest = {
  agent: AiVaultSessionTitle['agent']
  sessionId: string
  codexProviderId?: string
  transcriptPath?: string
}

export function aiVaultSessionTitleKey(request: AiVaultSessionTitleRequest): string {
  return `${agentDestinationKey(request.agent, request.codexProviderId)}\0${request.sessionId}`
}

export type AiVaultSessionTitlesArgs = {
  executionHostScope?: ExecutionHostId
  requests: AiVaultSessionTitleRequest[]
}

export type AiVaultSessionTitlesResult = {
  titles: AiVaultSessionTitle[]
}

export function isAiVaultTitleAgent(
  agent: string | null | undefined
): agent is AiVaultSessionTitle['agent'] {
  return (
    agent === 'claude' ||
    agent === 'codex' ||
    agent === 'codex-third-party' ||
    agent === 'antigravity'
  )
}

/** Kind is compared too, so a title whose text is unchanged can still become a known name. */
export function sameAiVaultSessionTitle(
  a: AiVaultSessionTitle | null | undefined,
  b: AiVaultSessionTitle | null | undefined
): boolean {
  return (
    a?.agent === b?.agent &&
    a?.codexProviderId === b?.codexProviderId &&
    a?.sessionId === b?.sessionId &&
    a?.title === b?.title &&
    a?.kind === b?.kind
  )
}
