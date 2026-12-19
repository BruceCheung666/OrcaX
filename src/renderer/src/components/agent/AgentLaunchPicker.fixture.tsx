import { translate } from '@/i18n/i18n'
import { useState } from 'react'
import { Terminal } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { AgentLaunchPicker } from './AgentLaunchPicker'
import { AgentLaunchPickerMenu } from './AgentLaunchPickerMenu'
import type { NewTabAgentMenuModel } from './launch-menu/new-tab-agent-menu-model'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentSessionModelOption } from '../../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import {
  level,
  CLAUDE_EFFORTS,
  model,
  entry,
  claudeModels,
  fastTier,
  codexModels,
  ENTRIES,
  menuModel
} from './agent-launch-picker-fixture-models'

const MODEL = menuModel(ENTRIES)

// A listing that failed offers Retry; the owner key names the picker's live acquisition.
const FAILED_ENTRIES: AgentPickerEntry[] = [
  ENTRIES[0],
  {
    ...entry('antigravity', 'Antigravity', ['chat', 'terminal']),
    catalogRead: 'failed',
    ownerKey: 'fixture'
  }
]

function HandOffField({ entries = ENTRIES }: { entries?: AgentPickerEntry[] }): React.JSX.Element {
  const [pick, setPick] = useState<{ agent: TuiAgent; draft?: AgentPickerDraft }>({
    agent: 'claude',
    draft: {
      agent: 'claude',
      surface: 'terminal',
      choices: { model: 'claude-opus-5-5', options: { effort: 'medium' } }
    }
  })
  return (
    <div className="min-h-[520px] bg-background p-4">
      <div className="w-[560px] space-y-1.5">
        <label className="text-xs font-medium">Agent</label>
        <AgentLaunchPicker
          model={entries === ENTRIES ? MODEL : menuModel(entries)}
          entries={entries}
          agent={pick.agent}
          value={pick.draft}
          cli={pick.draft?.surface !== 'chat'}
          onPick={(agent, draft) => setPick({ agent, draft })}
        />
      </div>
    </div>
  )
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 200))
const click = (selector: string) => document.querySelector<HTMLElement>(selector)?.click()
// The prompt composer is lazy; wait for it so the card has its full height.
const composerLoaded = async () => {
  for (
    let i = 0;
    i < 50 && !document.querySelector('[data-agent-launch-setup] [contenteditable]');
    i++
  ) {
    await settle()
  }
}
const openDropdown = async () => {
  const trigger = document.querySelector<HTMLElement>('[data-agent-launch-picker-trigger]')
  trigger?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
  await settle()
}

export const dropdownClaude = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: openDropdown
})

export const dropdownCodexMoreModels = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: async () => {
    await openDropdown()
    click('[role="tab"][aria-label="Codex"]')
    await settle()
    click('[cmdk-item][data-value="__legacy__"]')
    await settle()
  }
})

export const dropdownNotInstalled = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: async () => {
    await openDropdown()
    click('[role="tab"][aria-label="OpenCode"]')
    await settle()
  }
})

export const dropdownModelsFailed = defineFixture({
  width: 460,
  render: () => <HandOffField entries={FAILED_ENTRIES} />,
  interact: async () => {
    await openDropdown()
    click('[role="tab"][aria-label="Antigravity"]')
    await settle()
  }
})

const AGY_LEVELS = [level('low', 'low'), level('medium', 'medium'), level('high', 'high')]
// Rows a live agy chat reported, kept beside a shorter `agy models` run; Refresh lists again.
const AGY_ENTRIES: AgentPickerEntry[] = [
  ENTRIES[0],
  {
    ...entry(
      'antigravity',
      'Antigravity',
      ['chat', 'terminal'],
      [
        ['gemini-4-neon', 'Gemini 4 Neon'],
        ['gemini-4-argon', 'Gemini 4 Argon'],
        ['gemini-4-hydrogen', 'Gemini 4 Hydrogen'],
        ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
        ['claude-opus-5-5', 'Claude Opus 5.5'],
        ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
        ['gpt-oss-120b-medium', 'GPT-OSS 120B (Medium)']
      ].map(([id, label]) => model(id, label, id.startsWith('gpt') ? [] : AGY_LEVELS))
    ),
    ownerKey: 'fixture'
  }
]

export const dropdownAntigravityRefresh = defineFixture({
  width: 460,
  render: () => <HandOffField entries={AGY_ENTRIES} />,
  interact: async () => {
    await openDropdown()
    click('[role="tab"][aria-label="Antigravity"]')
    await settle()
  }
})

// Hand off from a conversation saved in a workspace sub-folder: no agent starts a chat there.
function chatInSubfolder(
  agent: TuiAgent,
  label: string,
  models: AgentSessionModelOption[]
): AgentPickerEntry {
  const base = entry(agent, label, ['terminal'], models)
  return { ...base, rows: [...base.rows, { kind: 'chat-unavailable', agent, reason: 'subfolder' }] }
}

export const dropdownChatInSubfolder = defineFixture({
  width: 460,
  render: () => (
    <HandOffField
      entries={[
        chatInSubfolder('claude', 'Claude', claudeModels),
        chatInSubfolder('codex', 'Codex', codexModels)
      ]}
    />
  ),
  interact: openDropdown
})

export const dropdownSearch = defineFixture({
  width: 460,
  render: () => <HandOffField />,
  interact: async () => {
    await openDropdown()
    const input = document.querySelector<HTMLInputElement>('[cmdk-input]')
    if (input) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        'gpt 6'
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settle()
  }
})

export const dropdownWithBlankTerminal = defineFixture({
  width: 460,
  render: () => (
    <div className="min-h-[520px] bg-background p-4">
      <div className="w-[420px]">
        <AgentLaunchPicker
          model={MODEL}
          entries={ENTRIES}
          agent="codex"
          emptyLabel="Blank Terminal"
          onSelectBlankTerminal={() => {}}
          onPick={() => {}}
        />
      </div>
    </div>
  ),
  interact: openDropdown
})

/** The form holds Blank Terminal: its rail tile is the selected tab. */
export const dropdownBlankTerminalCurrent = defineFixture({
  width: 460,
  render: () => (
    <div className="min-h-[200px] bg-background p-4">
      <div className="w-[420px]">
        <AgentLaunchPicker
          model={MODEL}
          entries={ENTRIES}
          agent={null}
          emptyLabel="Blank Terminal"
          onSelectBlankTerminal={() => {}}
          onPick={() => {}}
        />
      </div>
    </div>
  ),
  interact: openDropdown
})

/** The + menu: hovering an agent row opens the same card, without tabs, over the prompt and Launch. */
function NewTabMenu({
  entries = ENTRIES,
  model
}: {
  entries?: AgentPickerEntry[]
  model?: NewTabAgentMenuModel
}): React.JSX.Element {
  return (
    <div className="min-h-[520px] bg-background p-4">
      <DropdownMenu open modal={false}>
        <DropdownMenuTrigger className="sr-only">+</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <AgentLaunchPickerMenu
            model={model ?? (entries === ENTRIES ? MODEL : menuModel(entries))}
            entries={entries}
            hideSearch
            runLaunch={() => true}
          />
          <div className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <Terminal className="size-4" />
            Terminal
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

export const newTabSubmenu = defineFixture({
  width: 760,
  render: () => <NewTabMenu />,
  interact: async () => {
    click('[aria-label="Configure Claude"]')
    await settle()
  }
})

async function openCodexSetup(agent: string) {
  const label = translate('agentPicker.configure', 'Configure {{agent}}', { agent })
  const trigger = document.querySelector<HTMLButtonElement>(
    `button[aria-label="${CSS.escape(label)}"]`
  )
  if (!trigger) {
    throw new Error(`Missing setup button for ${agent}`)
  }
  trigger.click()
  await composerLoaded()
}

export const newTabProfile = defineFixture({
  width: 760,
  render: () => (
    <NewTabMenu
      model={{
        ...MODEL,
        codexProfiles: [
          {
            id: '10000000-0000-4000-a000-000000000001',
            name: 'Example API',
            baseUrl: 'https://example.invalid/v1',
            apiKeyEnv: 'EXAMPLE_API_KEY',
            model: 'gpt-6.1-sol',
            models: ['gpt-6.1-terra', 'custom-model']
          }
        ]
      }}
    />
  ),
  interact: () => openCodexSetup('Codex · Example API')
})

export const newTabSubmenuCodex = defineFixture({
  width: 760,
  render: () => <NewTabMenu />,
  interact: () => openCodexSetup('Codex')
})

/** Antigravity's card at full height: models, effort, prompt and both Launch buttons. */
export const newTabSubmenuAntigravity = defineFixture({
  width: 760,
  render: () => <NewTabMenu entries={[...ENTRIES.slice(0, 3), AGY_ENTRIES[1]]} />,
  interact: async () => {
    click('[aria-label="Configure Antigravity"]')
    await composerLoaded()
  }
})

/** A short window caps the card: the model list gives up room, the Launch row keeps its padding. */
export const newTabSubmenuShortWindow = defineFixture({
  width: 760,
  render: () => <NewTabMenu entries={[...ENTRIES.slice(0, 3), AGY_ENTRIES[1]]} />,
  interact: async () => {
    click('[aria-label="Configure Antigravity"]')
    await composerLoaded()
    const card = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-sub-content"]')
    card?.style.setProperty('max-height', '320px')
    await settle()
  }
})

/** No agent is ready, so the list holds the ones to install: Antigravity's chat offers to. */
export const newTabSetupChat = defineFixture({
  width: 320,
  render: () => (
    <NewTabMenu
      entries={[
        {
          ...entry('antigravity', 'Antigravity', ['chat']),
          rows: [{ kind: 'chat', agent: 'antigravity', setup: true }],
          defaultSurface: 'chat'
        }
      ]}
    />
  )
})

// Codex's widest effort row: every level it can advertise, then Fast.
const CODEX_ALL_EFFORTS = [level('minimal', 'Minimal'), ...CLAUDE_EFFORTS, level('ultra', 'Ultra')]
const WIDEST_ENTRIES = ENTRIES.map((row) =>
  row.agent === 'codex'
    ? entry(
        'codex',
        'Codex',
        ['chat', 'terminal'],
        [
          model('gpt-6.1-sol', 'GPT-6.1-Sol', CODEX_ALL_EFFORTS, {
            isDefault: true,
            serviceTiers: fastTier
          })
        ]
      )
    : row
)

/** The Settings › Source control recipe column: a 220px trigger. */
export const dropdownSettingsRecipeCodex = defineFixture({
  width: 460,
  render: () => (
    <div className="min-h-[360px] bg-background p-4">
      <div className="w-[220px]">
        <AgentLaunchPicker
          model={MODEL}
          entries={WIDEST_ENTRIES}
          agent="codex"
          value={{
            agent: 'codex',
            surface: 'terminal',
            choices: { model: 'gpt-6.1-sol', options: { effort: 'xhigh' } }
          }}
          onPick={() => {}}
        />
      </div>
    </div>
  ),
  interact: async () => {
    await openDropdown()
  }
})
