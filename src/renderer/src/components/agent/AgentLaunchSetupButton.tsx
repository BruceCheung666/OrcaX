import {
  selectedCodexProviderEntry,
  agentPickerDraftMatches
} from '../../../../shared/agent-launch/picker/agent-launch-picker-codex-provider'
import { useMemo, useState, type ReactElement } from 'react'
import { AgentLaunchSetupSubmenu } from './AgentLaunchSetupSubmenu'
import { useTranslate } from '@/i18n/use-translate'
import { AgentLaunchSetupPanel } from './AgentLaunchSetupPanel'
import type {
  AgentPickerDraft,
  AgentPickerEntry,
  AgentPickerDraftOwner
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

import { useAgentPickerSetup, type AgentPickerSetupIdentity } from './agent-launch-picker-drafts'

export {
  invalidateAgentPickerDrafts,
  retireAgentPickerDrafts,
  useAgentPickerDraftScope
} from './agent-launch-picker-drafts'
export type { AgentPickerSetupIdentity } from './agent-launch-picker-drafts'

export function AgentLaunchSetupButton({
  entry: source,
  draftScope,
  draftId = 'agent',
  preset,
  initial,
  seed,
  renderAnchor,
  disabled,
  terminalBlocked,
  open: controlledOpen,
  onOpenChange,
  returnFocus,
  onUse
}: {
  entry: AgentPickerEntry
  draftScope?: AgentPickerDraftOwner
  draftId?: string
  preset?: AgentPickerSetupIdentity
  initial?: AgentPickerDraft
  seed?: AgentPickerDraft
  renderAnchor: (trigger: ReactElement) => ReactElement
  disabled?: boolean
  terminalBlocked?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  returnFocus?: () => void
  onUse: (draft: AgentPickerDraft, entry: AgentPickerEntry) => boolean | void | Promise<boolean>
}) {
  const t = useTranslate()
  const [localOpen, setOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const [provider, setProvider] = useState<{ owner?: string; id: string }>()
  const host = source.draftTarget?.key ?? source.rows[0]?.executionHostId
  const entry = useMemo(
    () => selectedCodexProviderEntry(source, provider?.owner === host ? provider?.id : undefined),
    [source, provider, host]
  )
  const setup = useAgentPickerSetup({
    entry,
    initial: agentPickerDraftMatches(entry, initial) ? initial : undefined,
    seed: agentPickerDraftMatches(entry, seed) ? seed : undefined,
    draftScope,
    draftId,
    preset,
    open
  })
  const changeOpen = (next: boolean) => {
    if (next) {
      setup.activate()
    }
    if (controlledOpen === undefined) {
      setOpen(next)
    }
    onOpenChange?.(next)
  }
  const panel = (autoFocus: boolean) => (
    // Why flex: the panel's min-h-0 shrinks the model list, so a capped card never clips the Launch row.
    <div className="flex min-h-0 flex-col overflow-y-auto scrollbar-sleek">
      {setup.ready ? (
        <AgentLaunchSetupPanel
          key={JSON.stringify([host, entry.agent, entry.codexProviderId])}
          entry={entry}
          draft={setup.draft}
          getDraft={setup.getDraft}
          onProviderChange={(id) => setProvider({ owner: host, id })}
          disabled={disabled}
          autoFocus={autoFocus}
          terminalBlocked={terminalBlocked}
          onDraftChange={setup.change}
          onUse={(draft) => {
            if (terminalBlocked && draft.surface === 'terminal') {
              return false
            }
            const options = { ...draft, surface: setup.draft.surface }
            delete options.prompt
            if (!setup.accept(options)) {
              return false
            }
            const accepted = onUse(draft, entry)
            if (accepted !== false) {
              changeOpen(false)
            }
            return accepted
          }}
        />
      ) : null}
    </div>
  )
  return (
    <AgentLaunchSetupSubmenu
      open={open}
      onOpenChange={changeOpen}
      renderAnchor={renderAnchor}
      disabled={disabled}
      label={t('agentPicker.configure', 'Configure {{agent}}', { agent: entry.label })}
      returnFocus={returnFocus}
    >
      {panel}
    </AgentLaunchSetupSubmenu>
  )
}
