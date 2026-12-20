import { previewHookPresence } from '../../../shared/agent-hook-listener/presence/agent-hook-presence-transition'
import {
  needsHookRootEvidence,
  readHookProcessVerdict
} from '../../../shared/agent-hook-listener/presence/agent-hook-owner-presence'
import {
  isCodexAgent,
  THIRD_PARTY_CODEX
} from '../../../shared/agent-launch/catalog/agent-destination'
import type { AgentStatusObservationOrigin } from '../../../shared/agent-status/contracts/agent-status-observation'
import { resumedAcceptedTurn } from './pane-agent-turn-continuity'
import type { AgentHookEventPayload } from '../../../shared/agent-hook-listener/listener-event'
import { RelaySessionGenerations } from './server-relay-sessions'

import type { EnrichedAgentHookEventPayload, IncomingAgentHookEvent } from './server-types'

import { ClaudeOwedNotificationExpiryTimers } from '../../../shared/agent-hook-listener/providers/claude/background-tasks/claude-owed-notification-expiry-timers'
import { DshChildLivenessExpiryTimers } from '../../../shared/agent-hook-listener/providers/dsh/dsh-child-liveness-expiry-timers'
import { dshHookPaneKey } from '../../../shared/agent-hook-listener/providers/dsh/dsh-child-liveness'

import {
  shouldKeepClaudePermissionVisible,
  withHeldChildWaitMainAgent
} from './server-claude-status-rules'
import { AgentHookServerStatusApplication } from './server-status-application'
import { managedCodexTranscriptProvider } from '../../codex/providers/codex-provider-files'

export abstract class AgentHookServerStatusRowMutation extends AgentHookServerStatusApplication {
  private codexProviderLookup?: (paneKey: string) => string | undefined

  setCodexProviderLookup(lookup: ((paneKey: string) => string | undefined) | undefined): void {
    this.codexProviderLookup = lookup
  }

  // Both CLIs report codex. The pane launch owns the binding, never an OSC or hook payload.
  protected bindCodexProvider(
    incoming: IncomingAgentHookEvent,
    origin: AgentStatusObservationOrigin
  ): IncomingAgentHookEvent | null {
    const { agentType, codexProviderId } = incoming.payload
    if (!isCodexAgent(agentType)) {
      return codexProviderId === undefined ? incoming : null
    }
    const providerId =
      this.codexProviderLookup?.(incoming.paneKey) ??
      (origin === 'launch' && agentType === THIRD_PARTY_CODEX ? codexProviderId : undefined)
    const recorded = managedCodexTranscriptProvider(incoming.providerSession?.transcriptPath)
    if (recorded && recorded !== providerId) {
      return null
    }
    if (!providerId) {
      return agentType === THIRD_PARTY_CODEX || codexProviderId !== undefined ? null : incoming
    }
    if (codexProviderId !== undefined && codexProviderId !== providerId) {
      return null
    }
    return {
      ...incoming,
      payload: { ...incoming.payload, agentType: THIRD_PARTY_CODEX, codexProviderId: providerId }
    }
  }

  protected bindTerminalStatus<
    T extends {
      payload: AgentHookEventPayload['payload']
      origin?: 'process'
      fromProgramStatus?: true
    }
  >(paneKey: string, connectionId: string | null, event: T, recorded?: AgentHookEventPayload) {
    // Codex reports app=codex for every provider. Compare OSC with the hook under the PTY's binding.
    const bound = this.bindCodexProvider(
      { paneKey, connectionId, payload: event.payload },
      event.origin ?? 'osc'
    )
    if (!bound) {
      return null
    }
    // OSC 7501 names OpenCode 2 opencode. Keep its hook or launch generation.
    const payload: AgentHookEventPayload['payload'] =
      event.fromProgramStatus === true &&
      event.payload.agentType === 'opencode' &&
      recorded?.payload.agentType === 'opencode2'
        ? { ...event.payload, agentType: 'opencode2' }
        : bound.payload
    const changedProvider =
      isCodexAgent(payload.agentType) &&
      isCodexAgent(recorded?.payload.agentType) &&
      recorded?.payload.codexProviderId !== payload.codexProviderId
    return {
      event: bound.payload === event.payload ? event : { ...event, payload: bound.payload },
      payload,
      changedProvider
    }
  }

  protected previewStatusPresence(
    incoming: IncomingAgentHookEvent,
    recordedRow: AgentHookEventPayload | undefined,
    fromHook: boolean,
    retireBinding: boolean
  ) {
    const sender = incoming.agentPresence?.process
    return previewHookPresence(
      incoming,
      recordedRow,
      fromHook,
      retireBinding,
      // A relay's owner is root proof only with the binding this link issued for the pane; its
      // PID is never probed here. Without it the baseline never displaces a record.
      incoming.connectionId
        ? incoming.rooted && needsHookRootEvidence(recordedRow, sender)
          ? 'root'
          : undefined
        : readHookProcessVerdict(this.state, recordedRow, {
            paneKey: incoming.paneKey,
            process: sender
          })
    )
  }

  protected stripIngestOnlyFields(event: IncomingAgentHookEvent) {
    const {
      authorityRestartId,
      codexRosterAuthority,
      rooted: _rooted,
      liftRestartTokenFence,
      endedByUser: _endedByUser,
      spooledAgeMs: _spooledAgeMs,
      ...payload
    } = event
    return { authorityRestartId, codexRosterAuthority, liftRestartTokenFence, payload }
  }

  protected writeAdmittedLegacyStatusRow(
    entry: EnrichedAgentHookEventPayload,
    onCommitted?: () => void
  ): boolean {
    if (!this.writeLegacyStatusRow(entry)) {
      return false
    }
    onCommitted?.()
    return true
  }

  protected holdClaudePermissionRow(
    previous: EnrichedAgentHookEventPayload,
    incoming: AgentHookEventPayload,
    rowBefore: EnrichedAgentHookEventPayload | undefined,
    onAccepted?: () => void,
    onCommitted?: () => void
  ): EnrichedAgentHookEventPayload | null | undefined {
    if (!shouldKeepClaudePermissionVisible(previous, incoming)) {
      return null
    }
    const held = withHeldChildWaitMainAgent(previous, incoming)
    // Child prompts preserve main-agent progress and its paired shell evidence; the main agent's own waits do not.
    if (previous.toolAgentId) {
      onAccepted?.()
    }
    if (held !== previous) {
      if (
        !this.writeAdmittedLegacyStatusRow(held, previous.toolAgentId ? onCommitted : undefined)
      ) {
        return undefined
      }
      this.scheduleStatusPersist()
    } else if (previous.toolAgentId) {
      onCommitted?.()
    }
    this.commitStatusRowMutation(rowBefore, held)
    // Pushed readers need main-agent changes already visible in snapshots.
    if (held.payload !== previous.payload) {
      this.emitEnrichedStatus(held)
    }
    return held
  }

  protected preserveAcceptedTurn(
    previous: EnrichedAgentHookEventPayload | undefined,
    incoming: AgentHookEventPayload,
    before: EnrichedAgentHookEventPayload | undefined,
    origin: AgentStatusObservationOrigin,
    onCommitted?: () => void
  ): EnrichedAgentHookEventPayload | null | undefined {
    const resumed = previous && resumedAcceptedTurn(previous, incoming, origin)
    if (!resumed) {
      return null
    }
    if (!this.writeAdmittedLegacyStatusRow(resumed, onCommitted)) {
      return undefined
    }
    this.runtimeObservedStatusPaneKeys.add(resumed.paneKey)
    this.commitStatusRowMutation(before, resumed)
    this.scheduleStatusPersist()
    return resumed
  }

  protected readonly claudeOwedNotificationExpiry = new ClaudeOwedNotificationExpiryTimers(
    this.state
  )

  protected readonly dshChildLivenessExpiry = new DshChildLivenessExpiryTimers(this.state)

  protected readonly relaySessions = new RelaySessionGenerations()

  private readonly publishRestatedRow = (row: AgentHookEventPayload): void => {
    if (this.server) {
      this.applyRestatedStatus(row)
    }
  }

  protected rearmIgnoredDshHook(source: string, body: unknown): null {
    if (source === 'dsh') {
      const paneKey = dshHookPaneKey(this.state, body, this.env)
      if (paneKey) {
        this.dshChildLivenessExpiry.arm(paneKey, this.publishRestatedRow)
      }
    }
    return null
  }

  // Every row mutation passes here, including cancellation and pane moves.
  protected override commitStatusRowMutation(
    before: EnrichedAgentHookEventPayload | null | undefined,
    after: EnrichedAgentHookEventPayload | null | undefined,
    emit = true
  ): boolean {
    if (before && (!after || before.paneKey !== after.paneKey)) {
      this.dshChildLivenessExpiry.clear(before.paneKey)
    }
    if (after) {
      this.claudeOwedNotificationExpiry.arm(after.paneKey, this.publishRestatedRow)
      this.dshChildLivenessExpiry.arm(after.paneKey, this.publishRestatedRow)
    }
    return super.commitStatusRowMutation(before, after, emit)
  }
}
