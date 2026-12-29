import { THIRD_PARTY_CODEX } from '../../../src/shared/agent-launch/catalog/agent-destination'
import { useEffect, useRef, useState } from 'react'
import type { MobileAutomation } from './automation-reply-schema'
import { automationDraftEdits, newAutomationDraft, type AutomationDraft } from './automation-draft'
import {
  discardAutomationEditorDraft,
  laySavedEdits,
  readAutomationEditorDraft,
  saveAutomationEditorDraft,
  watchAutomationEditorDraft
} from './automation-editor-draft-row'

/** Which part of the editor a detail row opens; none opens all of it. */
export type AutomationEditorSection = 'prompt' | 'where' | 'when'
export const SECTION_FIELDS: Record<AutomationEditorSection, readonly string[]> = {
  prompt: ['prompt'],
  where: ['setupId', 'workspaceMode', 'workspaceId', 'agentId', 'codexProviderId', 'reuseSession'],
  when: ['rrule', 'timezone']
}

/** The editor's form, with the user's unsaved edits kept in a draft row and laid back over it on reopen. */
export function useAutomationEditorDraft(
  draftKey: string,
  current: MobileAutomation | undefined,
  initialDraft: AutomationDraft | undefined
) {
  const [saved] = useState(() => (initialDraft ? null : readAutomationEditorDraft(draftKey)))
  const restored = useRef(saved)
  const [draft, setDraft] = useState(
    () => initialDraft ?? { ...newAutomationDraft(current), ...saved }
  )
  const original = useRef(newAutomationDraft(current))

  useEffect(() => {
    return watchAutomationEditorDraft(draftKey, (edits) => {
      restored.current = edits
      setDraft((form) => laySavedEdits(form, original.current, edits))
    })
  }, [draftKey])

  useEffect(() => {
    const edits = automationDraftEdits(original.current, draft)
    // Reopening a draft after the host default changes must keep the selected destination.
    if (edits && draft.agentId === THIRD_PARTY_CODEX) {
      edits.agentId = draft.agentId
      edits.codexProviderId = draft.codexProviderId ?? ''
      edits.setupId = draft.setupId
    }
    saveAutomationEditorDraft(draftKey, edits)
  }, [draft, draftKey])

  return {
    draft,
    setDraft,
    original,
    // The form rebuilt from the host's values, with the saved edits on top.
    withSavedEdits: (form: AutomationDraft): AutomationDraft => ({ ...form, ...restored.current }),
    discard: () => discardAutomationEditorDraft(draftKey)
  }
}
