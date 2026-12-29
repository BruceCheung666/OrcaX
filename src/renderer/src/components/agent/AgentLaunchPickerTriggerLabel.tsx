import {
  agentLaunchSetupState,
  agentLaunchSetupSummaryParts,
  usePickedAgentModel
} from './agent-launch-setup-state'
import { useMemo } from 'react'
import { sayStartPageSessionOption } from '../native-chat/session/options/controls/native-chat-session-option-labels-text'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { rowLabel } from './launch-menu/agent-menu-row-presentation'
import type { ComponentProps, ReactElement, ReactNode, Ref } from 'react'
import { ChevronDown, MessageSquare, SquareTerminal, Terminal } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentDefaultContextMenu } from './agent-combobox-items'
import { cn } from '@/lib/class-names'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type {
  AgentPickerSurface,
  AgentPickerEntry,
  AgentPickerDraft
} from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { NativeChatModelPillLabel } from '../native-chat/session/options/controls/NativeChatModelPillLabel'
import { isTypedCharacterKey } from './use-agent-launch-picker-typed-query'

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

function OpensInTerminal({ children }: { children: ReactElement }) {
  const t = useTranslate()
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {t('agentPicker.opensInTerminal', 'Opens in terminal')}
      </TooltipContent>
    </Tooltip>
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
  terminalBadge = false,
  effortOf,
  isDefault = false,
  onSetDefault,
  onTriggerEnter,
  onTypeahead
}: {
  triggerRef: Ref<HTMLButtonElement>
  inline?: boolean | 'chip'
  triggerName: string
  disabled?: boolean
  open: boolean
  settled: boolean
  icon: ReactNode
  label: string
  detail?: string
  muted?: boolean
  surface?: AgentPickerSurface
  /** The chip opens a terminal, not a chat. */
  terminalBadge?: boolean
  isDefault?: boolean
  onSetDefault?: () => void
  onTriggerEnter?: () => void
  onTypeahead: (key: string) => void
} & Pick<ComponentProps<typeof NativeChatModelPillLabel>, 'effortOf'>) {
  return (
    <AgentDefaultContextMenu isDefault={isDefault} onSetDefault={onSetDefault}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={triggerRef}
          type="button"
          data-agent-launch-picker-trigger="true"
          // Why: the name carries the shown choice, as screen readers and voice control read it.
          aria-label={inline === true ? undefined : triggerName}
          variant={inline === 'chip' ? 'ghost' : 'outline'}
          size={inline ? 'xs' : 'default'}
          className={
            inline === 'chip' ? 'max-w-72' : inline ? 'min-w-0 max-w-full' : 'w-full min-w-0'
          }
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
            if (settled && isTypedCharacterKey(event) && /\S/.test(event.key)) {
              event.preventDefault()
              onTypeahead(event.key)
            }
          }}
        >
          {inline === 'chip' ? (
            <NativeChatModelPillLabel
              icon={icon}
              modelLabel={label}
              optionsLabel={detail}
              effortOf={effortOf}
              badge={
                terminalBadge ? (
                  <OpensInTerminal>
                    <Badge variant="chip" className="ml-0.5">
                      <Terminal />
                    </Badge>
                  </OpensInTerminal>
                ) : undefined
              }
              compactIcon={
                terminalBadge ? (
                  <>
                    {icon}
                    <OpensInTerminal>
                      <Terminal className="size-3.5 text-chat-foreground" />
                    </OpensInTerminal>
                  </>
                ) : (
                  icon
                )
              }
            />
          ) : (
            <>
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
            </>
          )}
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
  defaultModelLabel: string | undefined,
  listsOnlyWhileOpen: boolean,
  inline: boolean | 'chip' | undefined
) {
  const languageRevision = useUiLanguageRevision()
  // Why keyed on the draft's content and UI language: forms re-derive an equal draft on every
  // render, the summary rebuilds the agent's model catalog, and its labels are translated.
  const summaryKey = entry && draft && enabled ? JSON.stringify([languageRevision, draft]) : null
  const pickedModel = usePickedAgentModel(
    entry?.agent,
    entry?.rows[0]?.executionHostId,
    draft?.choices.model,
    draft?.codexProviderId ?? entry?.codexProviderId
  )
  return useMemo((): { model?: string; options: string[]; parts: string[] } => {
    if (!entry || !summaryKey) {
      return { options: [], parts: [] }
    }
    const [, parsed]: [unknown, AgentPickerDraft] = JSON.parse(summaryKey)
    const modelId = parsed.choices.model
    const listed =
      entry.catalog.origin !== 'unknown' &&
      entry.catalog.models.some((model) => model.id === modelId)
    const state = agentLaunchSetupState(
      pickedModel && !listed
        ? {
            ...entry,
            catalog: {
              origin: 'probe',
              fetchedAt: 0,
              models: [
                ...(entry.catalog.origin === 'unknown' ? [] : entry.catalog.models),
                pickedModel
              ]
            }
          }
        : entry,
      parsed
    )
    const { model, level, fast, speedLabel } = agentLaunchSetupSummaryParts(
      entry,
      state,
      defaultModelLabel,
      listsOnlyWhileOpen,
      inline === 'chip' ? sayStartPageSessionOption : undefined
    )
    const speed = fast || inline === 'chip' ? speedLabel : undefined
    const options = [level, speed].filter((part): part is string => Boolean(part))
    return { model, options, parts: model ? [model, ...options] : options }
  }, [entry, summaryKey, pickedModel, defaultModelLabel, listsOnlyWhileOpen, inline])
}
