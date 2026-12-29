import { hasMobileProvider } from '../../../agents/mobile-codex-providers'
import {
  useSavedHarnessDraft,
  setDraftTarget,
  toDraft,
  toWire,
  sameModel
} from './mobile-structured-harness-draft'
import {
  THIRD_PARTY_CODEX,
  agentDestinationKey
} from '../../../../../src/shared/agent-launch/catalog/agent-destination'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { recomputeOn } from '../../../hooks/recompute-on'
import { chosenModelOptionPicks } from '../../../../../src/shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { AgentSessionTargetSelectionResult } from '../../../../../src/shared/agent-session/agent-session-wire'
import { isAgentSessionProviderSwitchReleased } from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release'
import {
  harnessSwitchModelLabel,
  type StructuredAgentSessionStagedTargetSelection as StagedTarget,
  structuredTargetSelectionsEqual,
  validSessionDestination
} from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection as TargetSelection } from '../../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import { useMobileNativeChatDraftInputs } from '../composer/drafts/mobile-native-chat-draft-inputs'
import type { MobileNativeChatSavedTargetSelection as SavedTarget } from '../composer/drafts/mobile-native-chat-saved-drafts'
import { persistMobileStructuredOptionPicks } from '../input/session-options/mobile-native-chat-session-option-persistence'
import { mobileHarnessSwitchUnavailableReason } from './mobile-structured-agent-session-host-support'
import type {
  MobileStructuredAgentSessionArgs,
  MobileStructuredHarnessSwitch
} from './mobile-structured-agent-session-contract'
import type { MobileStructuredAgentMutate } from './use-mobile-structured-agent-mutation'

type Opt = {
  scopeKey: string
  fromDestination: string
  target: SavedTarget | null
  pending: boolean
  baseline?: TargetSelection | null
}
export function useMobileStructuredHarnessSwitch(
  args: Pick<
    MobileStructuredAgentSessionArgs,
    | 'client'
    | 'sessionId'
    | 'composerScopeKey'
    | 'providerSettings'
    | 'enabled'
    | 'connected'
    | 'hostSupport'
    | 'hostAppVersion'
    | 'clientAppVersion'
  > & {
    sessionKey: string
    activeAgent: string | null
    activeCodexProviderId?: string
    stagedTargetSelection: StagedTarget | null | undefined
    mutate: MobileStructuredAgentMutate
  }
): MobileStructuredHarnessSwitch {
  const { sessionKey, activeAgent, activeCodexProviderId, enabled, connected, hostSupport } = args
  const activeDestination = agentDestinationKey(activeAgent ?? '', activeCodexProviderId)
  const hostStaged = args.stagedTargetSelection
  const released = isAgentSessionProviderSwitchReleased()
  const switchProvider = released && enabled && connected && hostSupport?.switchProvider === true
  const stagedSupported = switchProvider && hostSupport?.stagedTargetSelection === true
  const unavailableReason = mobileHarnessSwitchUnavailableReason(args)
  const draftKey =
    args.composerScopeKey ?? (args.sessionId ? `structured-target:${sessionKey}` : null)
  const watchesDraft = released && enabled && draftKey !== null
  const picked = useMobileNativeChatDraftInputs(watchesDraft ? draftKey : null, 'targetSelection')
  const [optimistic, setOptimistic] = useState<Opt | null>(null)
  const [hostRev, setHostRev] = useState(0)
  const seqRef = useRef(0)
  const lastHostRef = useRef<{ scope: string; target: SavedTarget } | null>(null)
  const live = {
    args,
    draftKey,
    switchProvider,
    stagedSupported,
    unavailableReason,
    activeDestination
  }
  const liveRef = useRef(live)
  const savedHost = recomputeOn([hostRev, sessionKey, activeDestination], () => {
    const last = lastHostRef.current
    return last?.scope === sessionKey &&
      agentDestinationKey(last.target.pickedFromAgent, last.target.pickedFromCodexProviderId) ===
        activeDestination
      ? last.target
      : undefined
  })
  // The host's label names what it staged; a matching local pick's label fills in for older hosts.
  const hostLabel =
    hostStaged?.modelLabel ??
    (sameModel(savedHost, hostStaged ?? undefined) ? savedHost?.modelLabel : undefined)
  const hostDraft =
    hostStaged && activeAgent
      ? toDraft(hostStaged, activeAgent, activeCodexProviderId, hostLabel)
      : undefined
  const saveHost = (s: string, t?: SavedTarget) => {
    lastHostRef.current = t
      ? { scope: s, target: t }
      : lastHostRef.current?.scope === s
        ? null
        : lastHostRef.current
  }
  useLayoutEffect(() => {
    liveRef.current = live
    if (hostStaged !== undefined) {
      saveHost(sessionKey, hostDraft)
    }
  })
  useEffect(() => {
    seqRef.current += 1
    return () => void (seqRef.current += 1)
  }, [sessionKey, activeDestination])

  const optValid =
    optimistic?.scopeKey === sessionKey &&
    optimistic.fromDestination === activeDestination &&
    (optimistic.pending ||
      structuredTargetSelectionsEqual(hostStaged ?? undefined, optimistic.baseline ?? undefined))
  if (optimistic !== null && !optValid) {
    setOptimistic(null)
  }
  const activeOpt = optValid ? optimistic : null

  const validDraft =
    activeAgent &&
    picked &&
    agentDestinationKey(picked.agent, picked.codexProviderId) !== activeDestination &&
    agentDestinationKey(picked.pickedFromAgent, picked.pickedFromCodexProviderId) ===
      activeDestination
      ? picked
      : undefined

  const missingPick =
    validDraft?.agent === THIRD_PARTY_CODEX &&
    !hasMobileProvider(args.providerSettings, validDraft.codexProviderId)
      ? validDraft
      : undefined
  const staged = hostDraft ?? (hostStaged === null ? missingPick : undefined)
  useSavedHarnessDraft(
    watchesDraft ? draftKey : null,
    activeAgent,
    picked,
    validDraft,
    stagedSupported && !activeOpt?.pending && (hostStaged !== undefined || activeOpt !== null),
    activeOpt ? (activeOpt.target ?? undefined) : staged
  )

  const switchTo = useCallback(
    async (
      agent: string,
      options?: Readonly<Record<string, string>>,
      modelLabel?: string,
      permissionMode?: string,
      codexProviderId?: string
    ): Promise<boolean> => {
      const cur = liveRef.current
      const {
        activeAgent: from,
        activeCodexProviderId: fromId,
        sessionId: sid,
        sessionKey: scope,
        mutate
      } = cur.args
      if (
        !validSessionDestination(agent, codexProviderId) ||
        (agent === THIRD_PARTY_CODEX &&
          codexProviderId !== fromId &&
          cur.args.hostSupport?.codexProviders !== true)
      ) {
        return false
      }
      if (!from || !sid || !cur.switchProvider) {
        if (agent !== from || codexProviderId !== fromId || !from) {
          return false
        }
        if (lastHostRef.current?.scope === scope) {
          lastHostRef.current = null
          setHostRev((n) => n + 1)
        }
        if (cur.draftKey) {
          setDraftTarget(cur.draftKey, undefined)
        }
        return true
      }
      const req: TargetSelection = {
        agent,
        ...(codexProviderId && { codexProviderId }),
        ...(options && { options }),
        ...(permissionMode && { permissionMode })
      }
      const next = toDraft(req, from, fromId, modelLabel)
      const remember = () => {
        if (next) {
          const picks = [...chosenModelOptionPicks(options)]
          void persistMobileStructuredOptionPicks({
            client: cur.args.client,
            agent,
            picks,
            sessionId: sid
          })
        }
      }
      if (!cur.stagedSupported) {
        const saved = cur.draftKey ? setDraftTarget(cur.draftKey, next) : false
        if (saved) {
          remember()
        }
        return saved
      }
      const seq = ++seqRef.current
      setOptimistic({
        scopeKey: scope,
        fromDestination: cur.activeDestination,
        target: next ?? null,
        pending: true
      })
      const m = 'agentSession.setTargetSelection'
      const res = await mutate<AgentSessionTargetSelectionResult>(
        m,
        m,
        { targetSelection: next ? toWire(next) : null },
        () => seqRef.current === seq && liveRef.current.args.sessionKey === scope
      )
      if (seqRef.current !== seq || liveRef.current.args.sessionKey !== scope) {
        return res.status === 'accepted'
      }
      if (res.status !== 'accepted') {
        setOptimistic(null)
        return false
      }
      remember()
      const acc = res.value?.stagedTargetSelection ?? null
      if (
        next?.agent === THIRD_PARTY_CODEX &&
        (acc?.agent !== agent || acc.codexProviderId !== codexProviderId)
      ) {
        setOptimistic(null)
        return false
      }
      if (!next && !acc && cur.draftKey) {
        setDraftTarget(cur.draftKey, undefined)
      }
      const accDraft = acc
        ? (toDraft(acc, from, fromId, sameModel(acc, req) ? modelLabel : undefined) ?? null)
        : null
      saveHost(scope, accDraft ?? undefined)
      const hostNow = liveRef.current.args.stagedTargetSelection
      const synced =
        hostNow !== undefined &&
        structuredTargetSelectionsEqual(hostNow ?? undefined, acc ?? undefined)
      const nextOpt = {
        scopeKey: scope,
        fromDestination: cur.activeDestination,
        target: accDraft,
        pending: false,
        baseline: hostNow ?? null
      }
      setOptimistic(synced ? null : nextOpt)
      return true
    },
    []
  )

  const cancelSwitch = useCallback(async () => {
    const { activeAgent: agent, activeCodexProviderId: id } = liveRef.current.args
    return agent ? switchTo(agent, undefined, undefined, undefined, id) : false
  }, [switchTo])

  const cur = !activeAgent
    ? undefined
    : switchProvider
      ? activeOpt
        ? (activeOpt.target ?? undefined)
        : stagedSupported && hostStaged !== undefined
          ? staged
          : validDraft
      : released && enabled && !connected
        ? (savedHost ?? validDraft)
        : validDraft?.agent === THIRD_PARTY_CODEX
          ? validDraft
          : undefined
  const hostKnown = !stagedSupported || hostStaged !== undefined || activeOpt !== null
  const o = cur?.options
  const changedVia = cur && cur === hostDraft ? hostStaged?.changedBy?.via : undefined
  const targetModelLabel =
    cur?.modelLabel ?? (cur && o?.model ? harnessSwitchModelLabel(cur.agent, o.model) : undefined)
  return {
    activeAgent,
    ...(activeCodexProviderId && { activeCodexProviderId }),
    selectedCodexProviderId: cur ? cur.codexProviderId : activeCodexProviderId,
    pendingSwitch: cur
      ? {
          agent: cur.agent,
          ...(cur.codexProviderId && { codexProviderId: cur.codexProviderId }),
          ...(o?.model && { model: o.model }),
          ...(o?.effort && { effort: o.effort }),
          ...(o?.fastMode && { fastMode: o.fastMode }),
          ...(o?.serviceTier && { serviceTier: o.serviceTier }),
          ...(targetModelLabel && { modelLabel: targetModelLabel }),
          ...(changedVia && { changedVia })
        }
      : null,
    queuedSwitchAgent: null,
    selectedAgent: cur?.agent ?? activeAgent,
    switching: switchProvider && activeOpt?.pending === true,
    ...(activeAgent &&
      ((switchProvider && hostKnown) || (connected && cur?.agent === THIRD_PARTY_CODEX)) && {
        targetSelection: cur
          ? toWire(cur)
          : {
              agent: activeAgent,
              ...(activeCodexProviderId && { codexProviderId: activeCodexProviderId })
            }
      }),
    ...(cur && {
      pickedTargetSelection: toWire(cur),
      ...(targetModelLabel && { targetModelLabel }),
      ...(cur.modelLabel && { pickedModelLabel: cur.modelLabel })
    }),
    unavailableReason: switchProvider && activeAgent ? null : unavailableReason,
    switchTo,
    cancelSwitch
  }
}
