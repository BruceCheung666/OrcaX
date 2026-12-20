import { THIRD_PARTY_CODEX } from '../../../agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../agent-accounts/codex/codex-providers'
import type { AgentSessionAccountHome } from '../accounts/agent-session-account-home'
import { isAgentSessionProviderSwitchReleased } from './agent-session-provider-switch-release'
import {
  accountCodexProviderId,
  isAgentSessionAccountHome
} from '../accounts/agent-session-account-home'
import {
  decodePersistedAgentSessionProviderHandleChain,
  type PersistedAgentSessionProviderHandleLink,
  type StructuredAgentId
} from '../provider-handles/agent-session-provider-handle'
import { isStructuredAgentId } from '../provider-handles/agent-session-provider-handle-encoding'
import {
  isAgentSessionProviderContextBoundary,
  type AgentSessionProviderContextBoundary
} from '../../conversation-context/agent-session-provider-context'
import type { StructuredAgentSessionTargetSelection } from '../../requests/structured-agent-session-send-mutation'

export const AGENT_SESSION_HARNESS_SWITCHED_PRESENTATION = 'harness-switched' as const

const MAX_OPTION_KEY_OR_VALUE = 512
const MAX_OPTIONS_COUNT = 32
const MAX_DIVIDER_ID_LENGTH = 256

/** Records that this chat switched harnesses with prior history, so the next ordinary turn carries
 *  budgeted conversation context into the new harness until accepted. */
export type AgentSessionProviderHandoff = {
  fromProvider: StructuredAgentId
  fromCodexProviderId?: string
  toProvider: StructuredAgentId
  toCodexProviderId?: string
  switchedAt: number
  /** Deterministic clientMessageId of the inline divider written for this switch, reused if the
   *  user switches again before sending so no duplicate dividers pile up. */
  dividerItemId?: string
  /** Original provider's handle chain held until the target accepts a turn, so switching back
   *  before sending restores the native session without losing context or colliding. */
  previousHandleChain?: PersistedAgentSessionProviderHandleLink[]
  previousContextBoundary?: AgentSessionProviderContextBoundary
  /** Account home associated with `previousHandleChain`; prevents restoring onto a different account. */
  previousAccountHome?: AgentSessionAccountHome
  /** Operation ID of the `providerContextBoundary` minted by this switch; mismatch proves a newer `/clear`. */
  switchBoundaryOperationId?: string
  contextRequired: true
}

/** Structured metadata on an inline harness-switched status row in the journal and transcript. */
export type AgentSessionHarnessSwitchRow = {
  fromAgent: StructuredAgentId
  fromCodexProviderId?: string
  toAgent: StructuredAgentId
  toCodexProviderId?: string
  toModel?: string
}

export type AgentSessionProviderSwitchFields = {
  /** Pending conversation context handoff after switching harnesses with prior history. */
  providerHandoff?: AgentSessionProviderHandoff
  /** Runtime fence stamped at the most recent provider switch commit; rejects stale pre-switch options. */
  providerSwitchedAtFence?: number
  /** The divider that switch owes the transcript; the journal row is derived from it. */
  providerSwitchDivider?: AgentSessionHarnessSwitchRow
  /** Passive next-turn agent pick staged from the composer; inherited by non-composer wakes. */
  stagedTargetSelection?: StructuredAgentSessionTargetSelection
}

/** Each committed switch owns one divider row, named by its fence, so repair is idempotent. */
export function providerSwitchDividerItemId(switchedAtFence: number): string {
  return `harness-switch:fence-${switchedAtFence}`
}

function isProviderSwitchObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function validSessionDestination(agent: unknown, codexProviderId: unknown): boolean {
  return agent === THIRD_PARTY_CODEX
    ? isCodexProviderId(codexProviderId)
    : codexProviderId === undefined
}

export function sessionMatchesTarget(
  session: { provider: string; codexProviderId?: string },
  target: { agent: string; codexProviderId?: string }
): boolean {
  return session.provider === target.agent && session.codexProviderId === target.codexProviderId
}

/** A disabled switch feature must still respect a queued message's provider binding. */
export function providerBoundPick(
  owner: string | undefined,
  target: { agent: string } | undefined
): boolean {
  return owner === THIRD_PARTY_CODEX || target?.agent === THIRD_PARTY_CODEX
}

export function isAgentSessionOptions(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const entries = Object.entries(value)
  return (
    entries.length <= MAX_OPTIONS_COUNT &&
    entries.every(
      ([k, v]) =>
        typeof k === 'string' &&
        k.length > 0 &&
        k.length <= MAX_OPTION_KEY_OR_VALUE &&
        typeof v === 'string' &&
        v.length > 0 &&
        v.length <= MAX_OPTION_KEY_OR_VALUE
    )
  )
}

/** The options a queued card's turn runs with. While picks apply, a pick's own options decide (an
 *  empty set: none). Otherwise the card's own, unless its saved `optionsAgent` differs from the
 *  chat's current agent (legacy untagged cards drop stale options once the chat has switched). */
export function queuedCardTurnOptions<T extends Readonly<Record<string, string>>>(
  card: {
    readonly options?: T | null
    readonly optionsAgent?: string
    readonly targetSelection?: {
      readonly agent: string
      readonly codexProviderId?: string
      readonly options?: T
    }
  },
  picksApply: boolean | undefined = isAgentSessionProviderSwitchReleased(),
  chat?: {
    readonly provider?: string
    readonly codexProviderId?: string
    readonly providerSwitchedAtFence?: number
  }
): T | undefined {
  const pick = card.targetSelection
  if (pick && (picksApply || providerBoundPick(chat?.provider, pick))) {
    if (pick.options) {
      return Object.keys(pick.options).length > 0 ? pick.options : undefined
    }
    if (
      chat?.provider &&
      (pick.agent !== chat.provider || pick.codexProviderId !== chat.codexProviderId)
    ) {
      return undefined
    }
  }
  if (!card.options) {
    return undefined
  }
  if (card.optionsAgent !== undefined) {
    return chat?.provider !== undefined && card.optionsAgent !== chat.provider
      ? undefined
      : card.options
  }
  return chat?.providerSwitchedAtFence !== undefined ? undefined : card.options
}

export function isAgentSessionProviderHandoff(
  handoff: unknown
): handoff is AgentSessionProviderHandoff {
  if (!isProviderSwitchObject(handoff)) {
    return false
  }
  if (handoff.previousHandleChain !== undefined) {
    const chain = decodePersistedAgentSessionProviderHandleChain(handoff.previousHandleChain)
    if (
      !chain?.every(
        ({ handle }) =>
          handle.agent === handoff.fromProvider &&
          handle.codexProviderId === handoff.fromCodexProviderId
      )
    ) {
      return false
    }
  }
  return (
    isStructuredAgentId(handoff.fromProvider) &&
    isStructuredAgentId(handoff.toProvider) &&
    validSessionDestination(handoff.fromProvider, handoff.fromCodexProviderId) &&
    validSessionDestination(handoff.toProvider, handoff.toCodexProviderId) &&
    Number.isSafeInteger(handoff.switchedAt) &&
    handoff.contextRequired === true &&
    (handoff.dividerItemId === undefined ||
      (typeof handoff.dividerItemId === 'string' &&
        handoff.dividerItemId.length > 0 &&
        handoff.dividerItemId.length <= MAX_DIVIDER_ID_LENGTH)) &&
    (handoff.previousContextBoundary === undefined ||
      isAgentSessionProviderContextBoundary(handoff.previousContextBoundary)) &&
    (handoff.previousAccountHome === undefined ||
      (isAgentSessionAccountHome(handoff.previousAccountHome) &&
        accountCodexProviderId(handoff.previousAccountHome) === handoff.fromCodexProviderId)) &&
    (handoff.switchBoundaryOperationId === undefined ||
      (typeof handoff.switchBoundaryOperationId === 'string' &&
        handoff.switchBoundaryOperationId.length > 0 &&
        handoff.switchBoundaryOperationId.length <= MAX_DIVIDER_ID_LENGTH))
  )
}

export function isStructuredAgentSessionTargetSelection(
  value: unknown
): value is StructuredAgentSessionTargetSelection {
  if (!isProviderSwitchObject(value)) {
    return false
  }
  return (
    isStructuredAgentId(value.agent) &&
    validSessionDestination(value.agent, value.codexProviderId) &&
    (value.options === undefined || isAgentSessionOptions(value.options)) &&
    (value.permissionMode === undefined ||
      (typeof value.permissionMode === 'string' &&
        value.permissionMode.length > 0 &&
        value.permissionMode.length <= MAX_OPTION_KEY_OR_VALUE))
  )
}

export function structuredTargetSelectionsEqual(
  a: StructuredAgentSessionTargetSelection | undefined,
  b: StructuredAgentSessionTargetSelection | undefined
): boolean {
  if (a === b) {
    return true
  }
  if (
    !a ||
    !b ||
    a.agent !== b.agent ||
    a.codexProviderId !== b.codexProviderId ||
    a.permissionMode !== b.permissionMode
  ) {
    return false
  }
  const aEntries = a.options ? Object.entries(a.options) : []
  const bEntries = b.options ? Object.entries(b.options) : []
  return (
    aEntries.length === bEntries.length &&
    aEntries.every(([key, value]) => b.options?.[key] === value)
  )
}

export function hasValidOptionalProviderSwitchFields(record: {
  provider?: unknown
  codexProviderId?: unknown
  providerHandoff?: unknown
  providerSwitchedAtFence?: unknown
  providerSwitchDivider?: unknown
  stagedTargetSelection?: unknown
}): boolean {
  return (
    (record.providerSwitchDivider === undefined ||
      (isAgentSessionHarnessSwitchRow(record.providerSwitchDivider) &&
        record.providerSwitchDivider.toAgent === record.provider &&
        record.providerSwitchDivider.toCodexProviderId === record.codexProviderId)) &&
    (record.providerHandoff === undefined ||
      (isAgentSessionProviderHandoff(record.providerHandoff) &&
        record.providerHandoff.toProvider === record.provider &&
        record.providerHandoff.toCodexProviderId === record.codexProviderId)) &&
    (record.providerSwitchedAtFence === undefined ||
      (typeof record.providerSwitchedAtFence === 'number' &&
        Number.isSafeInteger(record.providerSwitchedAtFence) &&
        record.providerSwitchedAtFence > 0)) &&
    (record.stagedTargetSelection === undefined ||
      isStructuredAgentSessionTargetSelection(record.stagedTargetSelection))
  )
}

export function isAgentSessionHarnessSwitchRow(row: unknown): row is AgentSessionHarnessSwitchRow {
  if (!isProviderSwitchObject(row)) {
    return false
  }
  return (
    isStructuredAgentId(row.fromAgent) &&
    isStructuredAgentId(row.toAgent) &&
    validSessionDestination(row.fromAgent, row.fromCodexProviderId) &&
    validSessionDestination(row.toAgent, row.toCodexProviderId) &&
    (row.toModel === undefined ||
      (typeof row.toModel === 'string' &&
        row.toModel.length > 0 &&
        row.toModel.length <= MAX_OPTION_KEY_OR_VALUE))
  )
}
