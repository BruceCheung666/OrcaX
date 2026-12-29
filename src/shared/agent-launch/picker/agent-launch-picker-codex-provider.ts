import {
  codexProviderModelOptions,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../catalog/agent-destination'
import type { AgentDedicatedChoices } from '../choices/agent-launch-choices'
import type { AgentPickerEntry, AgentPickerDraft } from './agent-launch-picker'

/** A provider is a destination on the entry's host. Never substitute the current default for a stale ID. */
export function withCodexProvider(
  entry: AgentPickerEntry,
  settings: CodexProvidersSettings,
  id: string | null | undefined = entry.codexProviderId
): AgentPickerEntry {
  if (entry.agent !== THIRD_PARTY_CODEX) {
    return entry
  }
  const codexProviderId = id ?? settings.defaultCodexProviderId ?? undefined
  const provider = resolveCodexProvider(settings, codexProviderId)
  const models = provider ? codexProviderModelOptions(provider) : []
  const switched = entry.codexProviderId !== undefined && entry.codexProviderId !== codexProviderId
  const seed = (choices: AgentDedicatedChoices): AgentDedicatedChoices => {
    if (provider && !switched && choices.model && models.some((row) => row.id === choices.model)) {
      return choices
    }
    return {
      ...(provider ? { model: provider.model } : {}),
      ...(choices.permissionMode ? { permissionMode: choices.permissionMode } : {})
    }
  }
  return {
    ...entry,
    codexProviders: settings.codexProviders,
    defaultCodexProviderId: settings.defaultCodexProviderId,
    codexProviderId,
    rows: entry.rows.map((row) => ({ ...row, codexProviderId })),
    terminal: seed(entry.terminal),
    structured: seed(entry.structured),
    catalog: { origin: 'probe', fetchedAt: 0, models, listingNamesConfiguredModel: true },
    catalogRead: 'settled'
  }
}

export function selectedCodexProviderEntry(entry: AgentPickerEntry, id?: string): AgentPickerEntry {
  return entry.agent === THIRD_PARTY_CODEX && id !== undefined && id !== entry.codexProviderId
    ? withCodexProvider(entry, entry, id)
    : entry
}

export function excludingCodexProvider(entry: AgentPickerEntry, id: string): AgentPickerEntry {
  if (entry.agent !== THIRD_PARTY_CODEX) {
    return entry
  }
  return withCodexProvider(
    entry,
    {
      codexProviders: entry.codexProviders?.filter((provider) => provider.id !== id),
      defaultCodexProviderId:
        entry.defaultCodexProviderId === id ? null : entry.defaultCodexProviderId
    },
    entry.codexProviderId === id ? null : entry.codexProviderId
  )
}

export function agentPickerDestinationReady(entry: AgentPickerEntry): boolean {
  return (
    entry.agent !== THIRD_PARTY_CODEX ||
    Boolean(entry.codexProviderId && resolveCodexProvider(entry, entry.codexProviderId))
  )
}

export function agentPickerDraftMatches(
  entry: AgentPickerEntry,
  draft?: AgentPickerDraft
): draft is AgentPickerDraft {
  return draft?.agent === entry.agent && draft.codexProviderId === entry.codexProviderId
}
