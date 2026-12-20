import { useEffect } from 'react'
import {
  providerBoundPick,
  structuredTargetSelectionsEqual
} from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection as TargetSelection } from '../../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  mobileNativeChatDraftDestination,
  readMobileNativeChatDraftInputs,
  updateMobileNativeChatDraftInputs
} from '../composer/drafts/mobile-native-chat-draft-inputs'
import type { MobileNativeChatSavedTargetSelection as SavedTarget } from '../composer/drafts/mobile-native-chat-saved-drafts'

export const setDraftTarget = (key: string, targetSelection: SavedTarget | undefined): boolean => {
  const dest = mobileNativeChatDraftDestination(key)
  return dest.active
    ? (updateMobileNativeChatDraftInputs(dest, (cur) => ({
        ...cur,
        targetSelection,
        targetSelectionTouched: true
      })),
      true)
    : false
}
export const toWire = (p: TargetSelection): TargetSelection => ({
  agent: p.agent,
  ...(p.codexProviderId && { codexProviderId: p.codexProviderId }),
  ...(p.options && { options: p.options }),
  ...(p.permissionMode && { permissionMode: p.permissionMode })
})
export const toDraft = (
  t: TargetSelection,
  from: string,
  fromId?: string,
  modelLabel?: string
): SavedTarget | undefined =>
  t.agent === from && t.codexProviderId === fromId
    ? undefined
    : {
        ...toWire(t),
        pickedFromAgent: from,
        ...(fromId && { pickedFromCodexProviderId: fromId }),
        ...(modelLabel && { modelLabel })
      }
export const sameModel = (a?: TargetSelection, b?: TargetSelection) =>
  a?.agent === b?.agent &&
  a?.codexProviderId === b?.codexProviderId &&
  a?.options?.model === b?.options?.model

export function useSavedHarnessDraft(
  key: string | null,
  activeAgent: string | null,
  picked: SavedTarget | undefined,
  validDraft: SavedTarget | undefined,
  hostKnown: boolean,
  confirmed: SavedTarget | undefined
) {
  useEffect(() => {
    if (!key || !activeAgent || readMobileNativeChatDraftInputs(key).targetSelection !== picked) {
      return
    }
    // Keep a provider-bound pick across a cold offline launch, including a switch to another Codex provider.
    const next = hostKnown
      ? providerBoundPick(activeAgent, confirmed)
        ? confirmed
        : undefined
      : validDraft
    if (
      next !== picked &&
      (!structuredTargetSelectionsEqual(next, picked) ||
        next?.pickedFromAgent !== picked?.pickedFromAgent ||
        next?.pickedFromCodexProviderId !== picked?.pickedFromCodexProviderId ||
        next?.modelLabel !== picked?.modelLabel)
    ) {
      setDraftTarget(key, next)
    }
  }, [activeAgent, confirmed, hostKnown, key, picked, validDraft])
}
