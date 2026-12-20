import { THIRD_PARTY_CODEX } from '../../../../../../../shared/agent-launch/catalog/agent-destination'
import type { AgentSessionModelOption } from '../../../../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import {
  independentAgentModelCatalog,
  usesModelSpecificAcpEfforts
} from '../../../../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { SessionOptionDescriptor } from '../../../../../../../shared/native-chat/input/native-chat-session-options'

export function mergeLiveActiveCatalog(
  entry: AgentPickerEntry,
  liveModel?: SessionOptionDescriptor,
  liveOptions?: readonly SessionOptionDescriptor[]
): AgentPickerEntry {
  if (liveModel?.kind.type !== 'select' || liveModel.kind.choices.length === 0) {
    return entry
  }
  const hasCatalog = entry.catalog.origin !== 'unknown'
  if (
    hasCatalog &&
    (entry.agent === THIRD_PARTY_CODEX || independentAgentModelCatalog(entry.agent))
  ) {
    return entry
  }
  const toChoice = ({ value, label, description }: (typeof liveModel.kind.choices)[number]) => ({
    value,
    label,
    ...(description ? { description } : {})
  })
  const liveEffortOption = liveOptions?.find((row) => row.id === 'effort')
  const liveFastOption = liveOptions?.find((row) => row.id === 'fastMode')
  const liveServiceTierOption = liveOptions?.find((row) => row.id === 'serviceTier')
  const liveEfforts =
    liveEffortOption?.kind.type === 'select' ? liveEffortOption.kind.choices.map(toChoice) : []
  const defaultEffort =
    liveEffortOption?.kind.type === 'select' && liveEffortOption.valueSource !== 'unknown'
      ? liveEffortOption.kind.currentValue
      : undefined
  const supportsFastMode = liveFastOption?.kind.type === 'boolean' ? true : undefined
  const defaultFastMode =
    liveFastOption?.kind.type === 'boolean' && liveFastOption.valueSource !== 'unknown'
      ? liveFastOption.kind.currentValue
      : undefined
  const serviceTiers =
    liveServiceTierOption?.kind.type === 'select'
      ? liveServiceTierOption.kind.choices
          .filter((choice) => choice.value !== 'default')
          .map(toChoice)
      : []
  const currentValue = liveModel.fallbackModel ?? liveModel.kind.currentValue
  const buildLiveOption = (
    choice: (typeof liveModel.kind.choices)[number]
  ): AgentSessionModelOption => {
    const isCurrent = choice.value === currentValue
    return {
      id: choice.value,
      label: choice.label,
      ...(choice.description ? { description: choice.description } : {}),
      isDefault: !hasCatalog && isCurrent,
      ...(isCurrent && defaultEffort ? { defaultEffort } : {}),
      efforts: isCurrent ? liveEfforts : [],
      ...(!isCurrent && usesModelSpecificAcpEfforts(entry.agent)
        ? { effortsKnown: false as const }
        : {}),
      ...(isCurrent && supportsFastMode ? { supportsFastMode } : {}),
      ...(isCurrent && defaultFastMode !== undefined ? { defaultFastMode } : {}),
      ...(isCurrent && serviceTiers.length > 0 ? { serviceTiers } : {})
    }
  }
  if (entry.catalog.origin !== 'unknown') {
    const existingIds = new Set(entry.catalog.models.map((row) => row.id))
    const extras = liveModel.kind.choices
      .filter((choice) => choice.value.length > 0 && !existingIds.has(choice.value))
      .map(buildLiveOption)
    return extras.length === 0
      ? entry
      : { ...entry, catalog: { ...entry.catalog, models: [...entry.catalog.models, ...extras] } }
  }
  return {
    ...entry,
    catalog: {
      origin: 'live-session',
      fetchedAt: 0,
      models: liveModel.kind.choices.map(buildLiveOption)
    },
    catalogRead: 'settled'
  }
}
