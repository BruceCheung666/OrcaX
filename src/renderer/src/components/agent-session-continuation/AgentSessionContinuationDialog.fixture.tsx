import { translate } from '@/i18n/i18n'
import { defineFixture } from '../../component-fixtures/component-fixture'
import { setLocalRuntimeCapabilitiesForTests } from '@/runtime/hosts/capabilities/local-runtime-capabilities'
import {
  forgetHostStructuredAgents,
  loadHostStructuredAgents
} from '@/runtime/native-chat/agent-catalogs/host-structured-agents'
import { AGENT_SESSION_AGENTS_METHOD } from '../../../../shared/agent-session/agent-discovery/agent-session-registered-agents'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import { AGENT_SESSION_PERMISSION_OWN_RUNTIME_CAPABILITY } from '../../../../shared/agent-session/options/permissions/agent-session-permission-modes-capability'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useAppStore } from '@/store/index'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { getAgentCatalog } from '@/lib/agent-catalog/agent-catalog'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { CodexProvider } from '../../../../shared/agent-accounts/codex/codex-providers'
import type { AgentSessionContinuationRequest } from '../../../../shared/agent-session/conversation-context/agent-session-continuation'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../shared/worktree/types'
import { AgentSessionContinuationDialog } from './AgentSessionContinuationDialog'

const repo: Repo = {
  id: 'orca',
  path: '/Users/me/orca',
  displayName: 'orca',
  badgeColor: '',
  addedAt: 1
}

const worktree: Worktree = {
  id: 'orca::/Users/me/orca/workspaces/fix-login',
  repoId: repo.id,
  path: '/Users/me/orca/workspaces/fix-login',
  displayName: 'fix-login',
  branch: 'fix-login',
  head: 'abc123',
  isBare: false,
  isMainWorktree: false,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  sortOrder: 0,
  lastActivityAt: 1
}

const request: AgentSessionContinuationRequest = {
  source: {
    sourceAgent: 'claude',
    capturedText: 'Fixed the login redirect; tests pass except the SSO case.',
    sourceTitle: 'Fix login redirect',
    lastPrompt: 'Make the login redirect keep the return URL.',
    lastAssistantMessage: 'Fixed the login redirect; tests pass except the SSO case.'
  },
  worktreeId: worktree.id,
  workspacePath: worktree.path,
  launchSource: 'sidebar'
}

export const handoff = defineFixture({
  width: 640,
  store: { repos: [repo], worktreesByRepo: { [repo.id]: [worktree] } },
  render: () => (
    <div className="h-[460px] bg-background">
      <AgentSessionContinuationDialog open request={request} onOpenChange={() => {}} />
    </div>
  )
})

const codexProviders: CodexProvider[] = [
  {
    id: 'alpha',
    name: 'Alpha',
    enabled: true,
    baseUrl: 'https://alpha.invalid/v1',
    model: 'alpha-code',
    models: ['alpha-code', 'alpha-mini'],
    modelCapabilities: [
      {
        id: 'alpha-code',
        efforts: ['medium', 'high'],
        defaultEffort: 'high',
        serviceTiers: ['priority']
      }
    ]
  },
  {
    id: 'beta',
    name: 'Beta',
    enabled: true,
    baseUrl: 'https://beta.invalid/v1',
    model: 'beta-pro',
    models: ['beta-pro', 'beta-mini'],
    modelCapabilities: [{ id: 'beta-pro', efforts: ['low', 'medium'], defaultEffort: 'medium' }]
  }
]

function seedChatHost(agents: TuiAgent[]): void {
  const capabilities = [
    STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY,
    STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY,
    AGENT_SESSION_PERMISSION_OWN_RUNTIME_CAPABILITY
  ] as const
  setLocalRuntimeCapabilitiesForTests(capabilities)
  forgetHostStructuredAgents([LOCAL_EXECUTION_HOST_ID])
  const runtime = window.api.runtime
  const host = {
    ...runtime,
    call: (request: Parameters<typeof runtime.call>[0]) =>
      request.method === AGENT_SESSION_AGENTS_METHOD
        ? Promise.resolve({
            id: 'fixture',
            ok: true,
            _meta: {},
            result: { agents: agents.map((agent) => ({ agent, capabilities: {} })) }
          })
        : runtime.call(request)
  }
  Reflect.set(window.api, 'runtime', host)
  void loadHostStructuredAgents(LOCAL_EXECUTION_HOST_ID, capabilities, null).finally(() => {
    if (Object.is(window.api.runtime, host)) {
      Reflect.set(window.api, 'runtime', runtime)
    }
  })
}

async function openCodexPicker(
  showProviders: boolean,
  chooseChat: boolean,
  pickAlternative: boolean
): Promise<void> {
  const waitFor = async (selector: string) => {
    for (let frame = 0; frame < 90; frame++) {
      const button = document.querySelector<HTMLButtonElement>(selector)
      if (button && !button.disabled) {
        return button
      }
      await new Promise(requestAnimationFrame)
    }
    throw new Error(`Handoff picker did not render ${selector}. ${document.body.innerText}`)
  }
  const open = async () => {
    const trigger = await waitFor('[data-agent-launch-picker-trigger][aria-expanded="false"]')
    trigger.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
    )
  }
  await open()
  const providerLabel = translate('agentPicker.codexProvider', 'Provider')
  const providerSelector = `button[role="combobox"][aria-label="${providerLabel}"]`
  const listProviders = async () => {
    const provider = await waitFor(providerSelector)
    provider.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowDown' }))
    return await waitFor('[role="listbox"] [role="option"]')
  }
  if (pickAlternative) {
    const option = await listProviders()
    option.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }))
  }
  const openIn = translate('agentPicker.openIn', 'Open in')
  const chat = `[data-slot="toggle-group"][aria-label="${openIn}"] button:first-child`
  if (chooseChat) {
    const button = await waitFor(chat)
    button.click()
    await open()
    await waitFor(`${chat}[data-state="on"]`)
  }
  await waitFor(providerSelector)
  if (showProviders) {
    await listProviders()
  }
}

function codexHandoffFixture({
  avoidSourceAgent = false,
  official = true,
  showProviders = false,
  chooseChat = false,
  sourceIsDefault = false,
  language = 'en'
}: {
  avoidSourceAgent?: boolean
  official?: boolean
  showProviders?: boolean
  chooseChat?: boolean
  sourceIsDefault?: boolean
  language?: 'en' | 'zh'
}) {
  const agents: TuiAgent[] = official ? ['codex', 'codex-third-party'] : ['codex-third-party']
  const handoffRequest: AgentSessionContinuationRequest = {
    ...request,
    avoidSourceAgent,
    source: {
      ...request.source,
      sourceAgent: 'codex-third-party',
      codexProviderId: 'alpha',
      ...(language === 'zh' ? { sourceTitle: '修复登录重定向' } : {})
    }
  }
  return defineFixture({
    width: 740,
    store: {
      repos: [repo],
      worktreesByRepo: { [repo.id]: [worktree] },
      activeWorktreeId: worktree.id,
      settings: {
        ...getDefaultSettings('/fixture'),
        uiLanguage: language,
        defaultTuiAgent: 'codex-third-party',
        disabledTuiAgents: getAgentCatalog()
          .map((row) => row.id)
          .filter((agent) => !agents.includes(agent)),
        codexProviders,
        defaultCodexProviderId: sourceIsDefault ? 'alpha' : 'beta'
      },
      ensureDetectedAgents: async () => agents,
      refreshDetectedAgentsIfStale: async () => {}
    },
    setup: () => {
      seedChatHost(agents)
      // Changing disabled agents invalidates detection, so seed it after applying settings.
      useAppStore.setState({
        detectedAgentIds: agents,
        localDetectedAgentIdsByContext: { host: agents, 'host\u0000all-agents': agents }
      })
    },
    render: () => (
      <div className="h-[800px] bg-background">
        <AgentSessionContinuationDialog open request={handoffRequest} onOpenChange={() => {}} />
      </div>
    ),
    interact: () => openCodexPicker(showProviders, chooseChat, sourceIsDefault && chooseChat)
  })
}

export const handoffCodexProviders = codexHandoffFixture({})
export const handoffCodexProviderMenu = codexHandoffFixture({ showProviders: true })
export const handoffCodexLimit = codexHandoffFixture({
  avoidSourceAgent: true,
  showProviders: true
})
export const handoffCodexOfficialDisabled = codexHandoffFixture({
  avoidSourceAgent: true,
  official: false
})
export const handoffCodexChat = codexHandoffFixture({ avoidSourceAgent: true, chooseChat: true })

export const handoffCodexDefaultAtLimit = codexHandoffFixture({
  avoidSourceAgent: true,
  official: false,
  sourceIsDefault: true,
  language: 'zh',
  showProviders: true
})

export const handoffCodexSwitchAtLimit = codexHandoffFixture({
  avoidSourceAgent: true,
  official: false,
  sourceIsDefault: true,
  language: 'zh',
  chooseChat: true
})
