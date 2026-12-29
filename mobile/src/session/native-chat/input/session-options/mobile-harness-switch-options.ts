import type { AgentSessionModelCatalogResult } from '../../../../../../src/shared/agent-session/agent-session-wire'
import { listedModelDescribing } from '../../../../../../src/shared/agent-session/options/model-catalog/structured-agent-session-listed-model'
import { isTuiAgent } from '../../../../../../src/shared/agent-launch/catalog/tui-agent-config'
import { keptSetupCatalog } from '../../../../../../src/shared/agent-launch/picker/agent-launch-kept-setup-catalog'
import {
  agentPickerEntryOptions,
  agentPickerModels
} from '../../../../../../src/shared/agent-launch/picker/agent-launch-picker-catalog'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import type { HostModelChoices } from '../../../../bots/settings/use-bot-model-choices'
import type { MobileStructuredHarnessSwitch } from '../../agent-session/mobile-structured-agent-session-contract'

const TARGET_IDS = new Set(['effort', 'fastMode', 'serviceTier'])
const targetEntry = (agent: string, catalog: AgentSessionModelCatalogResult) =>
  isTuiAgent(agent)
    ? {
        agent,
        catalog: keptSetupCatalog(agent, catalog),
        defaultSurface: 'chat' as const,
        coherentCatalog: true,
        terminal: {}
      }
    : null

export function buildTargetSessionOptions(args: {
  pendingSwitch: MobileStructuredHarnessSwitch['pendingSwitch']
  host: HostModelChoices | null
  disabled: boolean
  modelRowLabel?: string
}): { descriptors: SessionOptionDescriptor[]; modelLabel: string | undefined } {
  const { pendingSwitch: p, host, disabled, modelRowLabel } = args
  const entry = p && host ? targetEntry(p.agent, host.catalog) : null
  if (!p || !entry) {
    return { descriptors: [], modelLabel: p?.modelLabel }
  }
  const models = agentPickerModels(entry, 'chat')
  const modelId = p.model ?? host?.seed?.model ?? models.find((m) => m.isDefault)?.id
  const modelLabel =
    (modelId ? listedModelDescribing(models, undefined, modelId)?.label : undefined) ?? p.modelLabel
  const descriptors: SessionOptionDescriptor[] =
    models.length > 0 || modelId
      ? [
          {
            id: 'model',
            label: modelRowLabel ?? '',
            category: 'model',
            transport: 'agent-session',
            settable: models.length > 0 && !disabled,
            valueSource: p.model ? 'applied' : modelId ? 'default' : 'unknown',
            kind: {
              type: 'select',
              currentValue: modelId,
              choices: models.map(({ id, label, description, isLegacy, hidden }) => ({
                value: id,
                label,
                ...(description && { description }),
                ...(isLegacy && { legacy: true as const }),
                ...(hidden && { hidden: true as const })
              }))
            }
          }
        ]
      : []
  for (const opt of agentPickerEntryOptions(entry, modelId, 'chat')) {
    if (!TARGET_IDS.has(opt.id)) {
      continue
    }
    const seeded = !p.model ? host?.seed?.[opt.id] : undefined
    const picked =
      opt.id === 'fastMode' ? p.fastMode : opt.id === 'effort' ? p.effort : p.serviceTier
    const base = {
      id: opt.id,
      label: opt.label,
      ...(opt.description && { description: opt.description }),
      category: opt.category,
      transport: 'agent-session' as const,
      settable: !disabled
    }
    if (opt.kind.type === 'boolean') {
      const currentValue =
        picked !== undefined
          ? picked === 'true'
          : seeded !== undefined
            ? seeded === 'true'
            : opt.kind.defaultValue
      descriptors.push({
        ...base,
        kind: { type: 'boolean', currentValue },
        valueSource: picked !== undefined ? 'applied' : 'default'
      })
    } else if (opt.kind.choices.length > 0) {
      const { choices } = opt.kind
      const validChoice = (candidate: string | undefined): string | undefined =>
        candidate !== undefined && choices.some((choice) => choice.value === candidate)
          ? candidate
          : undefined
      const validPicked = validChoice(picked)
      const currentValue =
        validPicked ?? validChoice(seeded) ?? (opt.kind.defaultValue || undefined)
      descriptors.push({
        ...base,
        kind: {
          type: 'select',
          currentValue,
          choices: opt.kind.choices.map(({ value, label, description }) => ({
            value,
            label,
            ...(description && { description })
          }))
        },
        valueSource: validPicked !== undefined ? 'applied' : currentValue ? 'default' : 'unknown'
      })
    }
  }
  return { descriptors, modelLabel }
}

export function buildTargetSwitchPatch(args: {
  harnessSwitch: MobileStructuredHarnessSwitch
  host: HostModelChoices | null
  descriptorId: string
  value: SessionOptionValue
}): { agent: string; options: Record<string, string>; modelLabel?: string } | null {
  const { harnessSwitch, host, descriptorId, value } = args
  const pending = harnessSwitch.pendingSwitch
  if (!pending) {
    return null
  }
  const options: Record<string, string> = { ...harnessSwitch.pickedTargetSelection?.options }
  const entry = host ? targetEntry(pending.agent, host.catalog) : null
  const models = entry ? agentPickerModels(entry, 'chat') : []
  if (descriptorId === 'model') {
    options.model = String(value)
    const nextOptions = entry
      ? new Map(agentPickerEntryOptions(entry, options.model, 'chat').map((o) => [o.id, o]))
      : null
    for (const id of TARGET_IDS) {
      const current = options[id]
      if (!nextOptions || current === undefined) {
        continue
      }
      const next = nextOptions.get(id)
      if (
        !next ||
        (next.kind.type === 'select' &&
          !next.kind.choices.some((choice) => choice.value === current))
      ) {
        delete options[id]
      }
    }
  } else {
    options[descriptorId] = typeof value === 'boolean' ? String(value) : value
  }
  const activeId = options.model ?? host?.seed?.model ?? models.find((m) => m.isDefault)?.id
  const modelLabel =
    (descriptorId === 'model' ? undefined : harnessSwitch.targetModelLabel) ??
    (activeId ? listedModelDescribing(models, undefined, activeId)?.label : undefined)
  return { agent: pending.agent, options, ...(modelLabel && { modelLabel }) }
}
