import { assertCodexProviderReceipt } from '../../../../../src/shared/agent-launch/startup/codex-provider-destination'
import type { MobileSessionTab } from '../../../session/tabs/mobile-session-tabs'
import type { RpcResponse } from '../../../transport/rpc/rpc-wire-types'
import type { MobileQuickCommandLaunch } from '../../quick-commands/quick-commands'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { NewTabAgentLaunchOptions } from '../../../session/agent-launch/new-tab-agent-host-launch'
import type { MobileNewTabAgentOption } from '../../../session/agent-launch/mobile-new-tab-agent-options'
import { sessionTabCreateTerminal } from '../../../session/tabs/mobile-session-tab-write-operations'

export type MobileSessionTerminalCreateOptions = NewTabAgentLaunchOptions & {
  errorToast?: string
  sourceChatFork?: { sessionId: string; agent: string }
  /** One of desktop's Windows shell entries; only sent to hosts that take a shell pick. */
  shell?: string
}

export function requestMobileSessionTerminalCreate(args: {
  client: RpcClient
  worktreeId: string
  afterTabId?: string
  clientMutationId: string
  agent?: MobileNewTabAgentOption['agent']
  codexProviderId?: string
  options?: MobileQuickCommandLaunch['options']
  shell?: string
  sourceChatFork?: { sessionId: string }
  viewMode?: 'chat'
}) {
  const {
    client,
    worktreeId,
    afterTabId,
    clientMutationId,
    agent,
    options,
    shell,
    sourceChatFork,
    viewMode
  } = args
  const params = {
    worktree: `id:${worktreeId}`,
    afterTabId,
    clientMutationId,
    ...(options?.startupCommand ? { command: options.startupCommand } : {}),
    ...(options?.startupCommandDelivery
      ? { startupCommandDelivery: options.startupCommandDelivery }
      : {}),
    ...(options?.agentPrompt ? { agentPrompt: options.agentPrompt } : {}),
    ...(agent ? { agent } : {}),
    ...(args.codexProviderId ? { codexProviderId: args.codexProviderId } : {}),
    ...(shell ? { shell } : {}),
    ...(sourceChatFork ? { sourceChatFork } : {}),
    ...(viewMode ? { viewMode } : {}),
    activate: false,
    select: true,
    navigation: 'caller' as const
  }
  return sourceChatFork
    ? sessionTabCreateTerminal.request(client, params, { timeoutMs: 120_000 })
    : sessionTabCreateTerminal.request(client, params)
}

export function readCreatedMobileTerminal(response: RpcResponse, codexProviderId?: string) {
  // A refused ordinary create throws the host's message into the existing catch.
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Preserve the established response shape at this boundary.
  const created = sessionTabCreateTerminal.interpret(response) as Extract<
    MobileSessionTab,
    { type: 'terminal' }
  >
  assertCodexProviderReceipt(codexProviderId, created)
  return created
}
