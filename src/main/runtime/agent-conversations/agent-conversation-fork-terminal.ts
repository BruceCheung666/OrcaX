import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '#shared/agent-conversations/agent-conversation-contracts'
import {
  agentPinsAccountHome,
  isLegacyAgentSessionAccountHome
} from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import { prepareStructuredChatCliFork } from '../../ai-vault/structured-sessions/structured-chat-cli-fork'
import { getSystemCodexHomePath } from '../../codex/configuration/homes/codex-home-paths'
import { structuredAgentRuntimeMetadata } from '../agent-session/installation/structured-agent-runtime-metadata'
import type { RpcContext } from '../rpc/core'
import { resolveAgentLaunchRuntime } from '../terminal/launch/agent-launch-scope-runtime'
import { buildMobileTerminalChatFork } from '../terminal/launch/mobile-terminal-chat-fork'
import type { AgentForkSource } from './agent-conversation-fork-source'
import { AgentConversationRefusal } from './agent-conversation-refusal'

export async function createForkTerminal(
  ctx: RpcContext,
  source: AgentForkSource,
  dispatch: () => void
) {
  const { runtime } = ctx
  const { workspaceId, agent, record } = source
  const selector = `id:${workspaceId}`
  const scope = await runtime.parts.catalog.resolveTerminalWorkspaceLaunchScope(
    selector,
    undefined,
    {
      readOnly: true
    }
  )
  const definition = structuredAgentRuntimeMetadata(agent)?.definition
  const home = record.accountHome
  if (
    scope.id !== workspaceId ||
    scope.connectionId ||
    !definition ||
    !agentPinsAccountHome(definition, home)
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'The source workspace or account is unavailable on this host.'
    )
  }
  const store = runtime.parts.host.requireStore()
  const launchRuntime = resolveAgentLaunchRuntime(store, scope, undefined, agent)
  const holder = await runtime.parts.tabs.callerTabLists.holderOf(selector, ctx.callerScope)
  source.requireCurrent()
  const prepared =
    source.kind === 'chat'
      ? await prepareStructuredChatCliFork(
          { sourceChat: { sessionId: source.forkFrom.sessionId, workspaceId }, fork: true },
          (args) => runtime.prepareAiVaultSessionResume(args)
        )
      : { useRealCodexHome: false, cliForkSource: source.cliForkSource }
  if (
    agent === 'codex' &&
    isLegacyAgentSessionAccountHome(home) &&
    normalizeRuntimePathForComparison(
      prepared.cliForkSource?.codexHome ?? getSystemCodexHomePath()
    ) !== normalizeRuntimePathForComparison(home.path)
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'The terminal would use another Codex account. Select the original account and retry.'
    )
  }
  const startup = buildMobileTerminalChatFork({
    prepared,
    settings: store.getSettings(),
    runtime: launchRuntime,
    sessionOptions: {
      ...record.options,
      ...(source.kind === 'chat' && source.record.permissionMode
        ? { permissionMode: source.record.permissionMode }
        : {})
    }
  })
  if (
    startup.launchAgent !== agent ||
    startup.codexProviderId !== source.codexProviderId ||
    !startup.command
  ) {
    throw new AgentConversationRefusal(
      CODES.forkUnavailable,
      'The terminal cannot fork this agent with its original provider.'
    )
  }
  if (source.kind === 'terminal') {
    await source.verifyTranscript()
  }
  source.requireCurrent()
  const terminal = await runtime.parts.launches.createTerminal(selector, {
    ...startup,
    ...(isLegacyAgentSessionAccountHome(home) && agent !== 'codex'
      ? { env: { ...startup.env, [home.variable]: home.path } }
      : {}),
    ...(holder ? { holder } : {}),
    viewMode: 'terminal',
    presentation: 'background',
    activate: false,
    focus: false,
    surfaceOwner: false,
    requireFreshPane: true,
    refuseSleptWorktree: true,
    onBeforeProviderSpawn: source.requireCurrent,
    onPtySpawnDispatched: dispatch
  })
  if (
    terminal.worktreeId !== workspaceId ||
    terminal.agentResumeRefused ||
    terminal.agentResumeUnavailable ||
    terminal.isReattach ||
    terminal.agentSessionDisposition === 'adopted' ||
    terminal.launchAgent !== agent ||
    terminal.codexProviderId !== source.codexProviderId
  ) {
    throw new Error('The host could not confirm a fresh terminal for this agent.')
  }
  return {
    handle: terminal.handle,
    paneKey: terminal.paneKey ?? undefined,
    terminalCreation: terminal,
    warning: terminal.warning
  }
}
