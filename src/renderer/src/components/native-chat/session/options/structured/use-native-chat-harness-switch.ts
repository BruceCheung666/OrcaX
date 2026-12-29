import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { isAgentSessionProviderSwitchReleased } from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import {
  harnessSwitchModelLabel,
  sessionMatchesTarget,
  structuredTargetSelectionsEqual,
  validSessionDestination
} from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import { AGENT_SESSION_STAGED_TARGET_SELECTION_CAPABILITY } from '../../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import {
  useHarnessSwitchAvailability,
  type NativeChatHarnessSwitchUnavailable,
  type NativeChatHarnessSwitchUnavailableReason
} from './use-harness-switch-availability'

export type { NativeChatHarnessSwitchUnavailable, NativeChatHarnessSwitchUnavailableReason }
import { composerPickIsCurrent } from '@/store/native-chat/drafts/native-chat-composer-draft-selection'
import {
  pickedSwitchSummary,
  resolveHarnessSwitchCurrent,
  sendableTargetSelection,
  setStructuredSessionStagedTarget,
  type OptimisticHarnessSwitchState
} from './native-chat-harness-switch-rpc'
import type { StructuredAgentSessionTargetSelection } from '../../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  readNativeChatComposerDraft,
  setNativeChatComposerTargetSelection,
  subscribeToNativeChatComposerDraft
} from '@/store/native-chat/drafts/native-chat-composer-draft-store'
import { structuredAgentSessionDraftScopeKey } from '@/store/native-chat/drafts/native-chat-draft-scope'
import { queuedAgentSwitch } from '../../../../../../../shared/agent-session/view/structured-agent-session-queued-cards'

import type {
  NativeChatHarnessSwitchControl,
  NativeChatHarnessSwitchArgs
} from './native-chat-harness-switch-contract'
export type { NativeChatHarnessSwitchControl } from './native-chat-harness-switch-contract'

export function useNativeChatHarnessSwitch(
  args: NativeChatHarnessSwitchArgs
): NativeChatHarnessSwitchControl | null {
  const {
    sessionId,
    target,
    activeAgent,
    activeCodexProviderId,
    fence,
    stagedTargetSelection,
    worktreeId,
    transportEnabled,
    queuedCards,
    hidePendingSwitchNotice
  } = args
  const { released, supported, unavailable } = useHarnessSwitchAvailability(target)
  const hostId = executionHostIdForStructuredTarget(target)
  const activeKnown = validSessionDestination(activeAgent, activeCodexProviderId)
  const stagedTargetCapability = useStructuredAgentSessionHostCapabilityState(
    target.kind === 'local' ? null : target,
    AGENT_SESSION_STAGED_TARGET_SELECTION_CAPABILITY,
    true
  )
  const stagedTargetSupported =
    supported && (target.kind === 'local' || stagedTargetCapability === 'supported')
  // Why the draft: the pick must outlive remounts and restarts until a send carries it.
  const scopeKey = structuredAgentSessionDraftScopeKey(sessionId)
  // Unreleased or unsupported, nothing reads a pick, so typing never wakes this hook.
  const watchesPick = supported && released && activeKnown
  const subscribe = useCallback(
    (listener: () => void) =>
      watchesPick ? subscribeToNativeChatComposerDraft(scopeKey, listener) : () => {},
    [scopeKey, watchesPick]
  )
  const picked = useSyncExternalStore(subscribe, () =>
    watchesPick ? readNativeChatComposerDraft(scopeKey).targetSelection : undefined
  )

  const [optimistic, setOptimistic] = useState<OptimisticHarnessSwitchState | null>(null)
  const requestSeqRef = useRef(0)
  const activeScopeRef = useRef(scopeKey)
  const latestHostStagedRef = useRef(stagedTargetSelection)
  useEffect(() => {
    activeScopeRef.current = scopeKey
    requestSeqRef.current += 1
  }, [scopeKey, hostId, activeAgent, activeCodexProviderId])
  useEffect(() => {
    latestHostStagedRef.current = stagedTargetSelection
  }, [stagedTargetSelection])
  const optimisticValid =
    optimistic !== null &&
    optimistic.scopeKey === scopeKey &&
    optimistic.hostId === hostId &&
    optimistic.fromAgent === activeAgent &&
    optimistic.fromCodexProviderId === activeCodexProviderId &&
    (optimistic.pending ||
      structuredTargetSelectionsEqual(
        stagedTargetSelection ?? undefined,
        optimistic.settledHostBaseline ?? undefined
      ))
  if (optimistic !== null && !optimisticValid) {
    setOptimistic(null)
  }
  const activeOptimistic = optimisticValid ? optimistic : null

  useEffect(() => {
    if (!watchesPick || !picked || (picked.pickedOnHost && picked.pickedOnHost !== hostId)) {
      return
    }
    const staleForAgent = !composerPickIsCurrent(picked, activeAgent, activeCodexProviderId, hostId)
    const clearedByHost =
      stagedTargetSupported && stagedTargetSelection === null && !activeOptimistic
    if (
      (staleForAgent || clearedByHost) &&
      readNativeChatComposerDraft(scopeKey).targetSelection === picked
    ) {
      setNativeChatComposerTargetSelection(scopeKey, undefined)
    }
  }, [
    activeAgent,
    activeCodexProviderId,
    hostId,
    activeOptimistic,
    picked,
    scopeKey,
    stagedTargetSelection,
    stagedTargetSupported,
    watchesPick
  ])

  const switchTo = useCallback(
    async (
      agent: string,
      options?: Readonly<Record<string, string>>,
      modelLabel?: string,
      codexProviderId?: string
    ): Promise<boolean> => {
      if (!activeKnown || !validSessionDestination(agent, codexProviderId)) {
        return false
      }
      const same = sessionMatchesTarget(
        { provider: activeAgent, codexProviderId: activeCodexProviderId },
        { agent, codexProviderId }
      )
      if (unavailable) {
        return same
      }
      if (!transportEnabled || !isAgentSessionProviderSwitchReleased()) {
        return false
      }
      const previousPicked = readNativeChatComposerDraft(scopeKey).targetSelection
      const nextDraft = same
        ? undefined
        : {
            agent,
            ...(codexProviderId ? { codexProviderId } : {}),
            ...(activeCodexProviderId ? { pickedFromCodexProviderId: activeCodexProviderId } : {}),
            ...(codexProviderId || activeCodexProviderId ? { pickedOnHost: hostId } : {}),
            ...(options ? { options } : {}),
            ...(modelLabel ? { modelLabel } : {}),
            pickedFromAgent: activeAgent
          }
      if (!setNativeChatComposerTargetSelection(scopeKey, nextDraft)) {
        return false
      }
      const remember = () => {
        if (!same) {
          rememberChosenModel(target, agent, options, sessionId)
        }
      }
      if (!stagedTargetSupported) {
        remember()
        return true
      }
      const seq = ++requestSeqRef.current
      const callScope = scopeKey
      setOptimistic({
        scopeKey: callScope,
        hostId,
        fromAgent: activeAgent,
        fromCodexProviderId: activeCodexProviderId,
        target: nextDraft ?? null,
        pending: true
      })
      const nextTargetSelection: StructuredAgentSessionTargetSelection | null = nextDraft
        ? sendableTargetSelection(nextDraft)
        : null
      const accepted = await setStructuredSessionStagedTarget({
        target,
        sessionId,
        fence,
        targetSelection: nextTargetSelection
      })
      if (requestSeqRef.current !== seq || activeScopeRef.current !== callScope) {
        return accepted
      }
      if (!accepted) {
        setOptimistic(null)
        setNativeChatComposerTargetSelection(callScope, previousPicked)
        return false
      }
      remember()
      const hostNow = latestHostStagedRef.current
      setOptimistic(
        hostNow !== undefined &&
          structuredTargetSelectionsEqual(hostNow ?? undefined, nextTargetSelection ?? undefined)
          ? null
          : {
              scopeKey: callScope,
              hostId,
              fromAgent: activeAgent,
              fromCodexProviderId: activeCodexProviderId,
              target: nextDraft ?? null,
              pending: false,
              settledHostBaseline: hostNow ?? null
            }
      )
      return true
    },
    [
      activeAgent,
      activeCodexProviderId,
      activeKnown,
      hostId,
      fence,
      scopeKey,
      sessionId,
      stagedTargetSupported,
      target,
      transportEnabled,
      unavailable
    ]
  )

  const queued = queuedCards ? queuedAgentSwitch(queuedCards) : null
  const queuedSwitchAgent = queued?.agent
  const queuedCodexProviderId = queued?.codexProviderId

  return useMemo(() => {
    if (unavailable) {
      return {
        activeAgent,
        activeCodexProviderId,
        pendingSwitch: null,
        selectedAgent: activeAgent,
        selectedCodexProviderId: activeCodexProviderId,
        switching: false,
        target,
        ...(worktreeId ? { worktreeId } : {}),
        unavailable,
        switchTo,
        ...(hidePendingSwitchNotice ? { hidePendingSwitchNotice: true } : {})
      }
    }
    if (!supported) {
      return null
    }
    const current = resolveHarnessSwitchCurrent({
      activeAgent,
      activeCodexProviderId,
      hostId,
      picked,
      activeOptimistic,
      stagedTargetSelection,
      stagedTargetSupported
    })
    const sendReleased = transportEnabled && released && activeKnown
    const pickedTargetSelection = current && sendableTargetSelection(current)
    const activeSelection = activeCodexProviderId
      ? { agent: activeAgent, codexProviderId: activeCodexProviderId }
      : { agent: activeAgent }
    return {
      activeAgent,
      activeCodexProviderId,
      pendingSwitch: current
        ? {
            ...pickedSwitchSummary(current),
            ...(current.changedBy?.via ? { changedVia: current.changedBy.via } : {})
          }
        : null,
      queuedSwitch: queuedSwitchAgent
        ? {
            agent: queuedSwitchAgent,
            ...(queuedCodexProviderId ? { codexProviderId: queuedCodexProviderId } : {})
          }
        : null,
      selectedAgent: current?.agent ?? activeAgent,
      selectedCodexProviderId: current ? current.codexProviderId : activeCodexProviderId,
      switching: false,
      target,
      ...(worktreeId ? { worktreeId } : {}),
      switchTo,
      ...(sendReleased ? { targetSelection: pickedTargetSelection || activeSelection } : {}),
      ...(current && pickedTargetSelection
        ? {
            pickedTargetSelection,
            targetModelLabel:
              current.modelLabel ??
              (current.options?.model
                ? harnessSwitchModelLabel(current.agent, current.options.model)
                : undefined)
          }
        : {}),
      ...(hidePendingSwitchNotice ? { hidePendingSwitchNotice: true } : {})
    }
  }, [
    unavailable,
    supported,
    released,
    activeAgent,
    activeCodexProviderId,
    activeKnown,
    hostId,
    picked,
    activeOptimistic,
    stagedTargetSelection,
    stagedTargetSupported,
    queuedSwitchAgent,
    queuedCodexProviderId,
    target,
    worktreeId,
    switchTo,
    transportEnabled,
    hidePendingSwitchNotice
  ])
}
