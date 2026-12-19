import { translate } from '@/i18n/i18n'
import type { NewTabAgentMenuModel } from './launch-menu/new-tab-agent-menu-model'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'

export const level = (value: string, label: string) => ({ value, label })
export const CLAUDE_EFFORTS = [
  level('low', 'Low'),
  level('medium', 'Medium'),
  level('high', 'High'),
  level('xhigh', 'Extra high'),
  level('max', 'Max')
]
const CODEX_EFFORTS = CLAUDE_EFFORTS.slice(0, 4)

export function model(
  id: string,
  label: string,
  efforts: AgentSessionModelOption['efforts'],
  extra: Partial<AgentSessionModelOption> = {}
): AgentSessionModelOption {
  return { id, label, isDefault: false, efforts, defaultEffort: 'medium', ...extra }
}

export function entry(
  agent: TuiAgent,
  label: string,
  surfaces: AgentPickerEntry['surfaces'],
  models: AgentSessionModelOption[] = []
): AgentPickerEntry {
  return {
    agent,
    label,
    rows: [
      surfaces.includes('terminal')
        ? { kind: 'cli', agent, ...(surfaces.includes('chat') ? { chat: true as const } : {}) }
        : { kind: 'chat-unavailable', agent, reason: 'not-installed' }
    ],
    surfaces,
    defaultSurface: 'terminal',
    terminal: {},
    structured: {},
    catalog: models.length
      ? { origin: 'probe', fetchedAt: 1, listingNamesConfiguredModel: true, models }
      : { origin: 'unknown' },
    catalogRead: 'settled'
  }
}

export const claudeModels = [
  model('claude-opus-5-5', 'Opus 5.5', CLAUDE_EFFORTS, {
    isDefault: true,
    supportsFastMode: true
  }),
  model('claude-sonnet-5-5', 'Sonnet 5.5', CLAUDE_EFFORTS, { supportsFastMode: true }),
  model('claude-fable-5', 'Fable 5', CLAUDE_EFFORTS),
  model('claude-haiku-5-5', 'Haiku 5.5', CLAUDE_EFFORTS.slice(0, 3))
]
export const fastTier = [
  { value: 'fast', label: translate('components.native-chat.composer.optionValue.fast', 'Fast') }
]
export const codexModels = [
  ['gpt-6.1-sol', 'GPT-6.1-Sol'],
  ['gpt-6.1-terra', 'GPT-6.1-Terra'],
  ['gpt-6-astra', 'GPT-6-Astra'],
  ['gpt-6-luna', 'GPT-6-Luna'],
  ['gpt-6-sol', 'GPT-6-Sol'],
  ['gpt-5.6-sol', 'GPT-5.6-Sol'],
  ['gpt-5.6-terra', 'GPT-5.6-Terra'],
  ['gpt-5.6-luna', 'GPT-5.6-Luna'],
  ['gpt-5.5', 'GPT-5.5']
].map(([id, label], index) =>
  model(id, label, CODEX_EFFORTS, { isDefault: index === 0, serviceTiers: fastTier })
)

export const ENTRIES: AgentPickerEntry[] = [
  entry('claude', 'Claude', ['chat', 'terminal'], claudeModels),
  entry('claude-agent-teams', 'Claude agent teams', ['terminal'], claudeModels),
  entry('codex', 'Codex', ['chat', 'terminal'], codexModels),
  entry('grok', 'Grok', ['terminal']),
  entry('opencode', 'OpenCode', []),
  entry('gemini', 'Gemini', ['terminal'])
]

export function menuModel(
  entries: AgentPickerEntry[]
): Extract<NewTabAgentMenuModel, { state: 'settled' }> {
  return {
    state: 'settled',
    rows: entries.flatMap((row) => row.rows),
    detection: {
      detectedIds: entries.map((row) => row.agent),
      isLoading: false,
      isRefreshing: false,
      detectionFailed: false,
      needsServerUpdate: false,
      refresh: async () => entries.map((row) => row.agent)
    }
  }
}
