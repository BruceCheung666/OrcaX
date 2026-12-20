import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { agentLaunchSetupSummary, usePickedAgentModel } from './agent-launch-setup-state'
import { useMemo } from 'react'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { rowLabel } from './launch-menu/agent-menu-row-presentation'
import type { ReactNode, Ref } from 'react'
import { ChevronDown, MessageSquare, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { AgentDefaultContextMenu } from './agent-combobox-items'
import { cn } from '@/lib/class-names'
import type { Translate } from '@/i18n/use-translate'
import type {
  AgentPickerSurface,
  AgentPickerEntry,
  AgentPickerDraft
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

/** Where an agent opens, as the field and its accessible name say it. */
export function agentSurfaceName(surface: AgentPickerSurface, t: Translate): string {
  return surface === 'chat'
    ? t('agentPicker.surfaceChat', 'Chat')
    : t('agentPicker.surfaceTerminal', 'Terminal')
}

/** The agent field's closed face: an icon, the label and its muted detail. `muted` reads the label as
 *  a placeholder, for a choice that names no agent. */
export function AgentLaunchPickerTriggerLabel({
  icon,
  label,
  detail,
  muted,
  surface
}: {
  icon: ReactNode
  label: string
  detail?: string
  muted?: boolean
  /** Shown right-aligned and muted: where the agent opens. */
  surface?: AgentPickerSurface
}) {
  return (
    <>
      {icon}
      <span className={cn('min-w-0 flex-1 truncate text-left', muted && 'text-muted-foreground')}>
        {label}
        {detail ? <span className="text-muted-foreground"> · {detail}</span> : null}
      </span>
      {surface ? (
        <span className="flex shrink-0 items-center text-muted-foreground" aria-hidden="true">
          {surface === 'chat' ? (
            <MessageSquare className="size-3.5" />
          ) : (
            <SquareTerminal className="size-3.5" />
          )}
        </span>
      ) : null}
    </>
  )
}

export function AgentLaunchPickerTrigger({
  triggerRef,
  inline,
  triggerName,
  disabled,
  open,
  settled,
  icon,
  label,
  detail,
  muted,
  surface,
  isDefault = false,
  onSetDefault,
  onTriggerEnter,
  onTypeahead
}: {
  triggerRef: Ref<HTMLButtonElement>
  inline?: boolean
  triggerName: string
  disabled?: boolean
  open: boolean
  settled: boolean
  icon: ReactNode
  label: string
  detail?: string
  muted?: boolean
  surface?: AgentPickerSurface
  isDefault?: boolean
  onSetDefault?: () => void
  onTriggerEnter?: () => void
  onTypeahead: (key: string) => void
}) {
  return (
    <AgentDefaultContextMenu isDefault={isDefault} onSetDefault={onSetDefault}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          data-agent-launch-picker-trigger="true"
          // Why: the name carries the shown choice, as screen readers and voice control read it.
          aria-label={inline ? undefined : triggerName}
          variant="outline"
          size={inline ? 'xs' : 'default'}
          className={inline ? 'min-w-0 max-w-full' : 'w-full min-w-0'}
          disabled={disabled || !settled}
          onKeyDown={(event) => {
            if (open) {
              return
            }
            if (event.key === 'Enter' && onTriggerEnter) {
              event.preventDefault()
              event.stopPropagation()
              onTriggerEnter()
              return
            }
            if (
              settled &&
              !event.metaKey &&
              !event.ctrlKey &&
              !event.altKey &&
              event.key.length === 1 &&
              /\S/.test(event.key)
            ) {
              event.preventDefault()
              onTypeahead(event.key)
            }
          }}
        >
          <AgentLaunchPickerTriggerLabel
            icon={icon}
            label={label}
            detail={detail}
            muted={muted}
            surface={surface}
          />
          <ChevronDown
            className={inline ? 'size-3 opacity-60' : 'size-3.5 text-muted-foreground'}
          />
        </Button>
      </DropdownMenuTrigger>
    </AgentDefaultContextMenu>
  )
}

export function agentPickerFieldLabel(
  {
    agent,
    entry,
    draft,
    surface,
    triggerLabel,
    withIcon,
    empty
  }: {
    agent: AgentPickerEntry['agent'] | null
    entry?: AgentPickerEntry
    draft?: AgentPickerDraft
    surface?: AgentPickerSurface
    triggerLabel?: string
    withIcon: boolean
    empty: string
  },
  t: Translate
) {
  const name = entry?.label ?? (agent ? getAgentLabel(agent) : empty)
  const label =
    agent && surface === 'terminal'
      ? rowLabel({ kind: 'cli', agent }, t)
      : agent && surface === 'chat'
        ? `${name} ${t('agentPicker.chatTag', '(Chat)')}`
        : name
  const shown = triggerLabel ?? label
  if (agent !== THIRD_PARTY_CODEX || withIcon) {
    return shown
  }
  const id = draft?.codexProviderId ?? entry?.codexProviderId
  const provider = entry?.codexProviders?.find((row) => row.id === id)?.name ?? id
  return [shown, provider ?? t('agentPicker.chooseCodexProvider', 'Choose a provider')].join(' · ')
}

export function useAgentPickerFieldSummary(
  entry: AgentPickerEntry | undefined,
  draft: AgentPickerDraft | undefined,
  enabled: boolean,
  defaultModelLabel?: string
) {
  const languageRevision = useUiLanguageRevision()
  // Why keyed on the draft's content and UI language: forms re-derive an equal draft on every
  // render, the summary rebuilds the agent's model catalog, and its labels are translated.
  const summaryKey = entry && draft && enabled ? JSON.stringify([languageRevision, draft]) : null
  const pickedModel = usePickedAgentModel(
    entry?.agent,
    entry?.rows[0]?.executionHostId,
    draft?.choices.model,
    draft?.codexProviderId
  )
  return useMemo(() => {
    if (!entry || !summaryKey) {
      return ''
    }
    const [, parsed]: [unknown, AgentPickerDraft] = JSON.parse(summaryKey)
    return agentLaunchSetupSummary(entry, parsed, pickedModel, defaultModelLabel).join(' · ')
  }, [entry, summaryKey, pickedModel, defaultModelLabel])
}
