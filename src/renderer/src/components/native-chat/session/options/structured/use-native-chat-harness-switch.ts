import { agentDestinationKey } from '#shared/agent-launch/catalog/agent-destination'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import { toast } from 'sonner'
import type { AgentSessionWriteFailure } from '#shared/agent-session/failures/agent-session-write-failure'
import { translate } from '@/i18n/i18n'
import { agentSessionWriteFailureText } from '@/lib/agent-session/failure-text/agent-session-write-notice-text'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useStructuredAgentSessionHostCapabilityState } from '@/runtime/native-chat/host-capabilities/structured-agent-session-host-capability'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { isAgentSessionProviderSwitchReleased } from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import {
  harnessSwitchModelLabel,
  sessionMatchesTarget,
  structuredTargetSelectionsEqual,
  validSessionDestination
} from '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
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
import {
  readNativeChatComposerDraft,
  readNativeChatComposerTargetSelection,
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

function switchFailureText(clearing: boolean, failure?: AgentSessionWriteFailure): string {
  if (clearing) {
    return failure?.kind === 'unconfirmed'
      ? translate(
          'components.native-chat.harnessSwitch.clearUnconfirmed',
          "Orca couldn't confirm the pending agent switch was cleared. Check the chat."
        )
      : translate(
          'components.native-chat.harnessSwitch.clearFailed',
          "The pending agent switch wasn't cleared."
        )
  }
  return failure
    ? agentSessionWriteFailureText(failure, 'option')
    : translate(
        'components.native-chat.harnessSwitch.saveFailed',
        "Couldn't save the agent switch. Try again."
      )
}

type DraftPick = ReturnType<typeof readNativeChatComposerTargetSelection>

// Newer requests may still hold a rejected or cleared pick as their rollback target.
const discardedPicks = new WeakMap<NonNullable<DraftPick>, DraftPick>()

function retainedPick(pick: DraftPick): DraftPick {
  let current = pick
  while (current && discardedPicks.has(current)) {
    current = discardedPicks.get(current)
  }
  return current
}

function discardPick(scopeKey: string, rejected: DraftPick, previous?: DraftPick): void {
  if (rejected) {
    if (discardedPicks.has(rejected)) {
      return
    }
    discardedPicks.set(rejected, previous)
  }
  if (readNativeChatComposerDraft(scopeKey).targetSelection === rejected) {
    setNativeChatComposerTargetSelection(scopeKey, retainedPick(previous))
  }
}

function confirmClear(scopeKey: string, hostId: string, previous: DraftPick): void {
  const cleared = retainedPick(previous)
  if (cleared && (!cleared.pickedOnHost || cleared.pickedOnHost === hostId)) {
    discardPick(scopeKey, cleared)
  }
}

function useHarnessSwitchRequests(scopeKey: string, hostId: string, activeAgent: string) {
  const requests = useRef({ scopeKey, hostId, activeAgent, latest: 0, lastClear: 0 })
  const mounted = useRef(false)
  const failureToast = useRef<string | number | null>(null)
  const clearFailure = useCallback(() => {
    if (failureToast.current !== null) {
      toast.dismiss(failureToast.current)
      failureToast.current = null
    }
  }, [])
  useLayoutEffect(() => {
    mounted.current = true
    // Activity reconnects effects when the same chat is shown again.
    const previous = requests.current
    if (
      previous.scopeKey !== scopeKey ||
      previous.hostId !== hostId ||
      previous.activeAgent !== activeAgent
    ) {
      requests.current = {
        scopeKey,
        hostId,
        activeAgent,
        latest: previous.latest + 1,
        lastClear: 0
      }
    }
    return () => {
      mounted.current = false
      clearFailure()
    }
  }, [scopeKey, hostId, activeAgent, clearFailure])
  const beginSwitch = useCallback(
    (agent: string, hasPick: boolean) => {
      clearFailure()
      return (failure?: AgentSessionWriteFailure) => {
        // A live setting write also clears the host pick, even when nothing is staged.
        if (mounted.current && (agent !== activeAgent || hasPick)) {
          failureToast.current = toast.error(switchFailureText(agent === activeAgent, failure))
        }
        return false
      }
    },
    [activeAgent, clearFailure]
  )
  const trackRequest = useCallback((clearing: boolean) => {
    const seq = ++requests.current.latest
    if (clearing) {
      requests.current.lastClear = seq
    }
    return {
      isLatest: () => requests.current.latest === seq,
      isLastClear: () => requests.current.lastClear === seq
    }
  }, [])
  return { trackRequest, beginSwitch }
}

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
  const hostId = getRuntimeTargetHostId(target)
  // Unreleased or unsupported, nothing reads a pick, so typing never wakes this hook.
  const watchesPick = supported && released && activeKnown
  const subscribe = useCallback(
    (listener: () => void) =>
      watchesPick ? subscribeToNativeChatComposerDraft(scopeKey, listener) : () => {},
    [scopeKey, watchesPick]
  )
  const picked = useSyncExternalStore(subscribe, () =>
    watchesPick ? readNativeChatComposerTargetSelection(scopeKey, hostId) : undefined
  )

  const [optimistic, setOptimistic] = useState<OptimisticHarnessSwitchState | null>(null)
  const { trackRequest, beginSwitch } = useHarnessSwitchRequests(
    scopeKey,
    hostId,
    agentDestinationKey(activeAgent, activeCodexProviderId)
  )
  const latestHostStagedRef = useRef(stagedTargetSelection)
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
  useEffect(() => {
    latestHostStagedRef.current = stagedTargetSelection
    if (optimistic && !optimisticValid) {
      setOptimistic(null)
    }
  }, [stagedTargetSelection, optimistic, optimisticValid])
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

  const current = useMemo(
    () =>
      resolveHarnessSwitchCurrent({
        activeAgent,
        activeCodexProviderId,
        hostId,
        picked,
        activeOptimistic,
        stagedTargetSelection,
        stagedTargetSupported
      }),
    [
      activeAgent,
      activeCodexProviderId,
      hostId,
      picked,
      activeOptimistic,
      stagedTargetSelection,
      stagedTargetSupported
    ]
  )
  const clearingPick = activeOptimistic?.clearingPick
  const hasPick = Boolean(current || clearingPick)
  const switchTo = useCallback(
    async (
      agent: string,
      options?: Readonly<Record<string, string>>,
      modelLabel?: string,
      confirmedHomeSwitch?: boolean,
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
      const refuse = beginSwitch(agentDestinationKey(agent, codexProviderId), hasPick)
      if (!transportEnabled || !isAgentSessionProviderSwitchReleased()) {
        return refuse()
      }
      const previousPicked = readNativeChatComposerDraft(scopeKey).targetSelection
      const nextDraft = same
        ? undefined
        : {
            agent,
            ...(codexProviderId ? { codexProviderId } : {}),
            ...(activeCodexProviderId ? { pickedFromCodexProviderId: activeCodexProviderId } : {}),
            ...(options ? { options } : {}),
            ...(modelLabel ? { modelLabel } : {}),
            pickedOnHost: hostId,
            pickedFromAgent: activeAgent
          }
      const clearingOtherHost =
        !nextDraft && previousPicked && !readNativeChatComposerTargetSelection(scopeKey, hostId)
      if (!clearingOtherHost && !setNativeChatComposerTargetSelection(scopeKey, nextDraft)) {
        return refuse()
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
      const request = trackRequest(!nextDraft)
      const pendingSwitch = {
        scopeKey,
        hostId,
        fromAgent: activeAgent,
        fromCodexProviderId: activeCodexProviderId,
        target: nextDraft ?? null,
        pending: true
      }
      const nextTargetSelection = nextDraft
        ? {
            ...sendableTargetSelection(nextDraft),
            ...(confirmedHomeSwitch && { confirmedHomeSwitch })
          }
        : null
      // Consecutive live choices can wait for the same clear. Only the latest applies.
      const sharedClear =
        !nextDraft && !previousPicked && clearingPick?.fence === fence ? clearingPick : undefined
      const result =
        sharedClear?.result ??
        setStructuredSessionStagedTarget({
          target,
          sessionId,
          fence,
          targetSelection: nextTargetSelection
        })
      const previous = previousPicked ?? clearingPick?.previous
      setOptimistic(
        !nextDraft && hasPick
          ? { ...pendingSwitch, clearingPick: { previous, fence, result } }
          : pendingSwitch
      )
      const failure = await result
      const latest = request.isLatest()
      // A rejected pick can still own the draft after navigation. An empty draft has no such identity.
      if (failure && (latest || nextDraft)) {
        discardPick(scopeKey, nextDraft, previous)
      } else if (!failure && !nextDraft && !clearingOtherHost) {
        confirmClear(scopeKey, hostId, previous)
      }
      if (!latest) {
        // A new agent pick supersedes the stage, but only a newer clear replaces the live options.
        return !failure && request.isLastClear()
      }
      if (failure) {
        setOptimistic(null)
        return refuse(failure)
      }
      remember()
      const hostNow = latestHostStagedRef.current
      setOptimistic(
        hostNow !== undefined &&
          structuredTargetSelectionsEqual(hostNow ?? undefined, nextTargetSelection ?? undefined)
          ? null
          : {
              ...pendingSwitch,
              pending: false,
              settledHostBaseline: hostNow ?? null
            }
      )
      return true
    },
    [
      activeAgent,
      beginSwitch,
      clearingPick,
      activeCodexProviderId,
      activeKnown,
      fence,
      hasPick,
      hostId,
      trackRequest,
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
      clearingPick: Boolean(clearingPick),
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
    clearingPick,
    current,
    queuedSwitchAgent,
    queuedCodexProviderId,
    target,
    worktreeId,
    switchTo,
    transportEnabled,
    hidePendingSwitchNotice
  ])
}
