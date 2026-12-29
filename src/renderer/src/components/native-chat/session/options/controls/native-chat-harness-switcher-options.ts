import { independentAgentModelCatalog } from '#shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import type { NativeChatHarnessSwitchControl } from '../structured/native-chat-harness-switch-contract'
import { mergeLiveActiveCatalog } from './native-chat-harness-switcher-catalog'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { isTuiAgent } from '../../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { selectedCodexProviderEntry } from '#shared/agent-launch/picker/agent-launch-picker-codex-provider'

import type { AgentDedicatedChoices } from '../../../../../../../shared/agent-launch/choices/agent-launch-choices'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { StructuredAgentId } from '../../../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { StructuredAgentSessionTargetSelection } from '../../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionChoiceShortLabel,
  type NativeChatSessionOptionSay
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { pickerConfirmsOption } from './native-chat-harness-switcher-effort'

/** Composer-side summary of a picked target agent before the next send commits the switch. */
export type NativeChatComposerPickedSwitch = {
  agent: StructuredAgentId
  codexProviderId?: string
  model?: string
  effort?: string
  fastMode?: string
  serviceTier?: string
}

export function switchOptionsFromChoices(
  choices: AgentDedicatedChoices
): Record<string, string> | undefined {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries({ model: choices.model, ...choices.options })) {
    if (typeof value === 'string' && value.length > 0) {
      result[key] = value
    }
  }
  return Object.keys(result).length > 0 ? result : undefined
}

export function switchModelLabel(
  entry: AgentPickerEntry,
  choices: AgentDedicatedChoices
): string | undefined {
  if (typeof choices.model !== 'string' || !entry.catalog || !('models' in entry.catalog)) {
    return undefined
  }
  return entry.catalog.models.find((item) => item.id === choices.model)?.label
}

// What a pick carries; other live rows (permission, mode) keep their own controls.
export const PICKED_IDS = new Set(['model', 'effort', 'fastMode', 'serviceTier'])

const descriptorValue = (row: SessionOptionDescriptor): string | undefined =>
  row.kind.type === 'boolean'
    ? String(row.kind.currentValue)
    : (row.fallbackModel ?? row.kind.currentValue)

/** The dropdown's value: the pick of another agent, else the running session's own setup. */
export function harnessSwitcherValue(
  picked: StructuredAgentSessionTargetSelection | undefined,
  activeAgent: string,
  live: readonly SessionOptionDescriptor[],
  activeCodexProviderId?: string
): AgentPickerDraft | undefined {
  const { model, ...options } = picked
    ? (picked.options ?? {})
    : Object.fromEntries(
        live.flatMap((row) => {
          const value = descriptorValue(row)
          return value && PICKED_IDS.has(row.id) && row.valueSource !== 'unknown'
            ? [[row.id, value]]
            : []
        })
      )
  const agent = picked?.agent ?? activeAgent
  if (!isTuiAgent(agent)) {
    return undefined
  }
  const codexProviderId = picked ? picked.codexProviderId : activeCodexProviderId
  return {
    agent,
    ...(codexProviderId ? { codexProviderId } : {}),
    surface: 'chat',
    choices: { ...(model ? { model } : {}), options }
  }
}

/** Unset only until the session answers; an agent-chosen (Auto) or signed-out row never settles. */
const modelRowStillLoading = (row: SessionOptionDescriptor): boolean =>
  row.kind.type === 'select' &&
  !row.kind.placeholder &&
  (row.disabledReason === 'available-after-session-start' ||
    row.disabledReason === 'models-loading')

/** Apply the running agent's picks model first so its levels apply to it. */
export function liveHarnessPick(
  picked: Record<string, string> | undefined,
  live: readonly SessionOptionDescriptor[],
  entry: AgentPickerEntry | undefined,
  modelPicked = false
): [SessionOptionDescriptor, SessionOptionValue][] {
  return Object.entries(picked ?? {})
    .filter(([id]) => PICKED_IDS.has(id))
    .sort(([a], [b]) => Number(b === 'model') - Number(a === 'model'))
    .flatMap(([id, value]) => {
      const row = live.find((candidate) => candidate.id === id)
      // Why: a picked model passes even when shown; the popover's set writes it only if default or unknown.
      const repick = modelPicked && id === 'model'
      // An effort edit can carry the model from before the chat switched.
      if (
        entry?.agent === 'antigravity' &&
        id === 'model' &&
        !modelPicked &&
        row?.kind.currentValue
      ) {
        return []
      }
      if (!row || row.action || (descriptorValue(row) === value && !repick)) {
        return []
      }
      if (
        !row.settable &&
        !(repick && modelRowStillLoading(row)) &&
        !pickerConfirmsOption(entry, live, picked, row, modelPicked)
      ) {
        return []
      }
      return [[row, row.kind.type === 'boolean' ? value === 'true' : value]]
    })
}

export function buildHarnessSwitcherChatEntries(
  entries: AgentPickerEntry[],
  activeAgent: string,
  selectedAgent: string,
  liveEffort?: string,
  liveModel?: SessionOptionDescriptor,
  liveOptions?: readonly SessionOptionDescriptor[],
  activeCodexProviderId?: string,
  selectedCodexProviderId?: string
): AgentPickerEntry[] {
  const filtered = entries.filter(
    (entry) =>
      entry.surfaces.includes('chat') ||
      entry.agent === activeAgent ||
      entry.agent === selectedAgent
  )
  const listed =
    isTuiAgent(activeAgent) && !filtered.some((entry) => entry.agent === activeAgent)
      ? [
          {
            agent: activeAgent,
            ...(activeCodexProviderId ? { codexProviderId: activeCodexProviderId } : {}),
            label: structuredAgentLabel(activeAgent),
            rows: [],
            surfaces: ['chat'],
            defaultSurface: 'chat',
            terminal: {},
            structured: {},
            catalog: { origin: 'unknown' },
            catalogRead: 'settled'
          } satisfies AgentPickerEntry,
          ...filtered
        ]
      : filtered
  // A Default level can't be set on a running session, so its level stands in as the default.
  return listed.map((entry) => {
    if (entry.agent !== activeAgent) {
      return entry.defaultSurface === 'chat' ? entry : { ...entry, defaultSurface: 'chat' }
    }
    const bound = selectedCodexProviderEntry(entry, activeCodexProviderId)
    const merged = mergeLiveActiveCatalog(bound, liveModel, liveOptions)
    // A running session with its own model list does not need defaults for a new chat.
    const useLive =
      selectedAgent === activeAgent &&
      selectedCodexProviderId === activeCodexProviderId &&
      entry.structuredDefaultsPending &&
      !independentAgentModelCatalog(entry.agent) &&
      liveModel?.settable &&
      liveModel.valueSource !== 'unknown' &&
      liveModel.kind.type === 'select' &&
      liveModel.kind.choices.length > 0
    const structured: AgentDedicatedChoices = useLive ? {} : merged.structured
    const options = liveEffort && { ...structured.options, effort: liveEffort }
    return {
      ...merged,
      defaultSurface: 'chat',
      surfaces: entry.surfaces.includes('chat') ? entry.surfaces : ['chat', ...entry.surfaces],
      ...(useLive ? { structuredDefaultsPending: false, structuredDefaultsUnread: true } : {}),
      structured: options ? { ...structured, options } : structured
    }
  })
}

/** The pill's options label; space-joined without dots, skipping a CLI-default pending effort. */
export function harnessSwitchOptionsLabel(
  pendingSwitch: NativeChatComposerPickedSwitch | null,
  liveOptionsLabel: string,
  say: NativeChatSessionOptionSay
): string {
  if (!pendingSwitch) {
    return liveOptionsLabel.replaceAll(' · ', ' ')
  }
  return pendingSwitch.effort && pendingSwitch.effort !== 'default'
    ? nativeChatSessionChoiceShortLabel(
        { value: pendingSwitch.effort, label: pendingSwitch.effort },
        say,
        'effort'
      )
    : ''
}

// Keep visible value text inside the accessible name for voice control (WCAG 2.5.3).
const pillAccessibleName = (title: string, value: string, t: Translate = translate): string =>
  value === title
    ? title
    : t('components.native-chat.composer.pillAccessibleName', '{{value0}} {{value1}}', {
        value0: title,
        value1: value
      })

/** Accessible name, tooltip and aria-description for the composer option trigger. */
export function sessionOptionTriggerCopy(
  switching: boolean,
  modelLabel: string,
  optionsLabel: string,
  shownAgentLabel: string | null,
  knownModel: boolean,
  pendingSwitch: NativeChatComposerPickedSwitch | null,
  pendingSwitchHint: string | null,
  effortLabel: string | null,
  modelTitle: string,
  optionsTitle: string,
  t: Translate,
  say: NativeChatSessionOptionSay
) {
  const fallback = t('components.native-chat.composer.modelAndEffort', 'Model and effort')
  if (!switching) {
    const tooltipLabel = knownModel
      ? [modelLabel, effortLabel].filter(Boolean).join(' · ')
      : fallback
    const modelName = knownModel ? pillAccessibleName(modelTitle, tooltipLabel, t) : tooltipLabel
    return {
      accessibleName: optionsLabel
        ? `${modelName}, ${pillAccessibleName(optionsTitle, optionsLabel, t)}`
        : modelName,
      tooltipLabel,
      ariaDescription: undefined
    }
  }
  const eff = pendingSwitch?.effort
  const fullEffort = pendingSwitch
    ? eff
      ? eff === 'default'
        ? t('agentPicker.effortDefault', 'Default')
        : nativeChatSessionChoiceLabel({ value: eff, label: eff }, say, 'effort')
      : null
    : effortLabel
  const agentPart = shownAgentLabel && shownAgentLabel !== modelLabel ? shownAgentLabel : null
  const visible = optionsLabel ? `${modelLabel} ${optionsLabel}` : modelLabel
  return {
    accessibleName: agentPart ? `${visible}, ${agentPart}` : visible,
    tooltipLabel:
      pendingSwitch || knownModel
        ? [modelLabel, agentPart, fullEffort].filter(Boolean).join(' · ')
        : (shownAgentLabel ?? fallback),
    ariaDescription: [fullEffort, pendingSwitchHint].filter(Boolean).join('. ') || undefined
  }
}

export function harnessSwitchHint(
  selection:
    | Pick<
        NativeChatHarnessSwitchControl,
        'pendingSwitch' | 'queuedSwitch' | 'hidePendingSwitchNotice' | 'targetModelLabel'
      >
    | null
    | undefined,
  names: ReadonlyMap<string, string> | undefined,
  t: Translate
): string | null {
  const next = selection?.pendingSwitch ?? selection?.queuedSwitch
  if (!next || selection?.hidePendingSwitchNotice) {
    return null
  }
  const agent = structuredAgentLabel(next.agent, next.codexProviderId, names)
  if (selection?.pendingSwitch) {
    const words = t(
      'components.native-chat.harnessSwitch.pendingNextTurn',
      'Switches to {{agent}} for your next message',
      { agent: selection.targetModelLabel ?? agent }
    )
    return selection.pendingSwitch.changedVia === 'cli'
      ? `${words} · ${t('components.native-chat.harnessSwitch.viaCli', 'via CLI')}`
      : words
  }
  return t(
    'components.native-chat.harnessSwitch.queuedMessageSwitchesTo',
    'Queued message switches to {{agent}}',
    { agent }
  )
}
