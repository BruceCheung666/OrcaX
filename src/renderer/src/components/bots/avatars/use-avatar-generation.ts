import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { resolveCodexProvider } from '#shared/agent-accounts/codex/codex-providers'
import { appStoreActions } from '@/store/actions'
// Generating an avatar with a local image-capable agent. The run lives in the request store: unmounting
// the hook releases it, which ends a run for a bot not yet made and lets one for a bot that exists go on.
import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { botRefKey } from '@/lib/bot-hosts'
import type {
  AvatarAgentChoice,
  AvatarGenerationFailure,
  AvatarImageAgent,
  AvatarImageAgentStatus
} from '../../../../../shared/avatar-generation/avatar-generation-contract'
import { pickAvatarAgent } from '../../../../../shared/avatar-generation/avatar-generation-agent-choice'
import { refreshAvatarCapability, useAvatarCapability } from './avatar-generation-capability-store'
import {
  avatarRequestPending,
  cancelAvatarRequest,
  handOffAvatarRequest,
  releaseAvatarRequest,
  setWaitingPicture,
  startAvatarRequest,
  useBotRequest,
  useWaitingPicture,
  type AvatarRequestHost,
  type AvatarRequestOwner,
  type GeneratedAvatar
} from './avatar-generation-requests'

const NO_AGENTS: readonly AvatarImageAgentStatus[] = []

export type AvatarGenerationRun =
  | { kind: 'idle' }
  | { kind: 'running'; agent: AvatarImageAgent }
  | { kind: 'error'; failure: AvatarGenerationFailure; agent?: AvatarImageAgent }

function rememberAgent(choice: AvatarAgentChoice): void {
  const { settings } = useAppStore.getState()
  if (settings && settings.avatarGenerationAgent !== choice) {
    void appStoreActions.updateSettings({ avatarGenerationAgent: choice })
  }
}

let draftCount = 0

export type AvatarGenerationOptions = { owner: () => AvatarRequestOwner; onFailed?: () => void }
/** A Generate face's: `background` when its host keeps it above the picker's popover. */
export type GenerateFaceOptions = AvatarGenerationOptions & { background?: boolean }

/** A name for a bot not yet made, for the picture waiting for it. */
export function newAvatarDraftKey(): string {
  draftCount += 1
  return `avatar-draft:${draftCount}`
}

/** A picture made waits for `owner` until it is used or discarded. `onReady` and `onFailed` run as a run
 *  of this host's ends, after its state is set. */
export function useAvatarGeneration(
  onReady: () => void,
  { owner, onFailed }: AvatarGenerationOptions
): {
  agents: readonly AvatarImageAgentStatus[]
  /** null while no agent is ready or still checking. */
  agent: AvatarImageAgent | null
  codexProviderId?: string
  selectAgent: (agent: AvatarImageAgent, codexProviderId?: string) => void
  run: AvatarGenerationRun
  /** Made and not yet decided on; kept through later runs that fail or are canceled. */
  waiting: GeneratedAvatar | null
  /** What the run in progress, or else the waiting picture, was asked for. */
  asked: string | null
  /** Drops the waiting picture. */
  settle: () => void
  generate: (description: string) => void
  cancel: () => void
  clearError: () => void
  /** Create took the dialog's picture: a run still going follows the bot being made. */
  handOff: (
    target: Parameters<typeof handOffAvatarRequest>[1]
  ) => ReturnType<typeof handOffAvatarRequest>
  /** Releases a run still going (as unmounting does) and drops the waiting picture. */
  reset: () => void
} {
  const disabled = useAppStoreKey('settings', (settings) => settings?.disabledTuiAgents)
  const providers = useAppStoreKey('settings', (settings) => settings?.codexProviders)
  const agents = (useAvatarCapability() ?? NO_AGENTS).filter(
    (entry) =>
      !disabled?.includes(entry.agent) &&
      (entry.agent !== THIRD_PARTY_CODEX || providers?.some((row) => row.enabled))
  )
  const remembered = useAppStoreKey('settings', (settings) => settings?.avatarGenerationAgent)
  const [chosen, setChosen] = useState<AvatarAgentChoice | null>(null)
  const selection = chosen ?? remembered
  const provider =
    selection && typeof selection === 'object' && selection.codexProviderId
      ? resolveCodexProvider({ codexProviders: providers }, selection.codexProviderId)
      : null
  const selected = pickAvatarAgent(
    agents,
    typeof chosen === 'string' ? chosen : chosen?.agent,
    typeof remembered === 'string' ? remembered : remembered?.agent
  )
  const agent = selected === THIRD_PARTY_CODEX && !provider ? null : selected
  const codexProviderId = agent === THIRD_PARTY_CODEX ? provider?.id : undefined
  const [ownRun, setRun] = useState<AvatarGenerationRun>({ kind: 'idle' })
  const current = useRef<string | null>(null)
  const latest = useRef({ onReady, onFailed })
  useEffect(() => {
    latest.current = { onReady, onFailed }
  })
  const target = owner()
  const draftKey = target.kind === 'draft' ? target.key : null
  const key = target.kind === 'bot' ? botRefKey(target.bot) : target.key
  const waiting = useWaitingPicture(key)
  // A run started before this mount (Settings left and opened again) still shows, and can be canceled.
  const active = useBotRequest(key)
  const run: AvatarGenerationRun = active ? { kind: 'running', agent: active.agent } : ownRun

  useEffect(() => {
    // Picks up agents installed or signed in since the last check, for the next open's layout.
    refreshAvatarCapability()
    return () => {
      if (current.current) {
        releaseAvatarRequest(current.current)
        current.current = null
      }
      if (draftKey) {
        setWaitingPicture(draftKey, null)
      }
    }
  }, [draftKey])

  const selectAgent = (next: AvatarImageAgent, id?: string): void => {
    if (!agents.some((entry) => entry.agent === next && entry.status === 'ready')) {
      return
    }
    const choice: AvatarAgentChoice =
      next === THIRD_PARTY_CODEX && id ? { agent: next, codexProviderId: id } : next
    if (
      next === THIRD_PARTY_CODEX &&
      (!id || !resolveCodexProvider({ codexProviders: providers }, id))
    ) {
      return
    }
    setChosen(choice)
    rememberAgent(choice)
    if (run.kind === 'error') {
      setRun({ kind: 'idle' })
    }
  }

  const generate = (description: string): void => {
    const text = description.trim()
    if (!text || !agent || active || avatarRequestPending(current.current)) {
      return
    }
    const runAgent = agent
    let id: string | null = null
    const ours = (): boolean => id !== null && current.current === id
    const host: AvatarRequestHost = {
      landed: () => {
        if (ours()) {
          current.current = null
          setRun({ kind: 'idle' })
          latest.current.onReady()
        }
      },
      failed: (failure, failedAgent) => {
        if (ours()) {
          current.current = null
          if (failure === 'signed-out' && failedAgent) {
            setChosen((now) => (now === failedAgent ? null : now))
          }
          setRun({ kind: 'error', failure, agent: failedAgent })
          latest.current.onFailed?.()
        }
      },
      ended: () => {
        if (ours()) {
          current.current = null
          setRun({ kind: 'idle' })
        }
      }
    }
    id = startAvatarRequest({
      description: text,
      agent,
      codexProviderId,
      owner: target,
      host
    })
    if (!id) {
      return
    }
    current.current = id
    setRun({ kind: 'running', agent: runAgent })
  }

  const cancel = (): void => {
    const requestId = current.current ?? active?.id
    current.current = null
    setRun({ kind: 'idle' })
    if (requestId) {
      cancelAvatarRequest(requestId)
    }
  }

  return {
    agents,
    agent,
    codexProviderId,
    selectAgent,
    run,
    waiting,
    asked: active?.description ?? waiting?.description ?? null,
    settle: () => setWaitingPicture(key, null),
    generate,
    cancel,
    clearError: () => setRun((now) => (now.kind === 'error' ? { kind: 'idle' } : now)),
    handOff: (target) => handOffAvatarRequest(current.current, target),
    reset: () => {
      if (current.current) {
        releaseAvatarRequest(current.current)
        current.current = null
      }
      setRun({ kind: 'idle' })
      setWaitingPicture(key, null)
    }
  }
}
