import { randomUUID } from 'node:crypto'
import { AGENT_CONVERSATION_REFUSAL_CODES as CODES } from '#shared/agent-conversations/agent-conversation-contracts'
import type { AgentLaunchResult } from '#shared/agent-launch/contracts/agent-launch-intent'
import { isDefinitiveAgentSessionCreateRefusal } from '#shared/agent-session/failures/agent-session-definitive-refusal'
import { isAgentSessionRefusalError } from '#shared/agent-session/failures/agent-session-wire-refusals'
import { createOrcaSessionId } from '#shared/agent-session/identity/orca-session-address'
import { agentSessionAccountHomesEqual } from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { canonicalAgentSessionDigest } from '#shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import type { StructuredAgentSessionFirstMessage } from '#shared/agent-session/lifecycle/operations/structured-agent-session-create'
import { structuredAgentSessionTabId } from '#shared/agent-session/view/structured-agent-session-projection'
import type { AgentForkRequest } from '#shared/rpc-contract/agent-conversation-params'
import { openAgentLaunch } from '../../agent-launch/agent-launch-executor'
import { chatAuthorOf } from '../../bots/team-share/bot-share-chats'
import { callerTabPerson } from '../../bots/team-share/teammate-rules'
import { OrchestrationError } from '../orchestration/orchestration-error'
import type { RpcContext } from '../rpc/core'
import { joinAgentLaunch } from '../rpc/methods/agent-launch/agent-launch-active'
import { settleQuietly } from '../rpc/methods/agent-launch/agent-launch-execution-outcome'
import { resolveUnlaunchedIntent } from '../rpc/methods/agent-launch/agent-launch-intent-resolution'
import {
  admitAgentLaunchOperation,
  type AgentLaunchAdmission
} from '../rpc/methods/agent-launch/agent-launch-replay'
import { agentLaunchSurfaceFactory } from '../rpc/methods/agent-launch/agent-launch-surfaces'
import { supportsAgentLaunch } from '../rpc/methods/agent-launch/agent-launch-target-authorization'
import {
  prepareStructuredAgentSessionCreateForWorktree,
  commitStructuredAgentSessionCreate,
  structuredAgentSessionCreateIntentFingerprint
} from '../rpc/methods/structured-sessions/creation/structured-agent-session-create'
import { requireStructuredCapability } from '../rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import { resolveAgentForkSource, type AgentForkSource } from './agent-conversation-fork-source'
import { createForkTerminal } from './agent-conversation-fork-terminal'
import { AgentConversationRefusal } from './agent-conversation-refusal'

class ForkRefusedBeforeCommit extends OrchestrationError {}

type ForkAdmission = Extract<AgentLaunchAdmission, { decision: 'execute' }>

async function createForkChat(
  ctx: RpcContext,
  source: AgentForkSource,
  admission: ForkAdmission,
  dispatch: () => void,
  firstMessage?: StructuredAgentSessionFirstMessage
) {
  const sessionId = createOrcaSessionId(randomUUID)
  const caller = { callerKey: admission.callerKey }
  source.requireCurrent()
  const history =
    source.kind === 'chat'
      ? { forkFrom: source.forkFrom }
      : {
          resumeFrom: { providerSessionId: await source.copyForChat(sessionId) },
          options: source.record.options,
          optionsMode: 'replace-model-selection' as const
        }
  const args = {
    runtime: ctx.runtime,
    ensureHost: async () => source.host,
    caller,
    envelope: {
      sessionId,
      clientOperationId: admission.attachOperationId,
      expectedRuntimeFence: null,
      payloadFingerprint: ''
    },
    worktree: `id:${source.workspaceId}`,
    agent: source.agent,
    codexProviderId: source.codexProviderId,
    firstMessage,
    atRest: true,
    ...history
  }
  args.envelope.payloadFingerprint = structuredAgentSessionCreateIntentFingerprint(args)
  const prepared = await prepareStructuredAgentSessionCreateForWorktree(args)
  const { attachParams } = prepared
  try {
    source.requireCurrent()
    const fork = attachParams.fork
    if (fork) {
      attachParams.fork = {
        ...fork,
        withAdmission: (run) =>
          fork.withAdmission(() => {
            source.requireCurrent()
            return run()
          })
      }
    }
    if (
      !prepared.atRest ||
      prepared.tab?.workspaceId !== source.workspaceId ||
      attachParams.agent !== source.agent ||
      attachParams.codexProviderId !== source.codexProviderId ||
      !agentSessionAccountHomesEqual(attachParams.accountHome, source.record.accountHome) ||
      (source.kind === 'chat'
        ? !attachParams.fork
        : !attachParams.adopt?.transcriptPath ||
          attachParams.adopt.providerHandle.codexProviderId !== source.codexProviderId ||
          attachParams.adopt.providerHandle.nativeId !== history.resumeFrom?.providerSessionId)
    ) {
      throw new AgentConversationRefusal(
        CODES.forkUnavailable,
        'The host could not verify an independent copy in the source account.'
      )
    }
  } catch (error) {
    attachParams.fork?.prepared.close()
    throw error
  }
  dispatch()
  const created = await commitStructuredAgentSessionCreate({
    runtime: ctx.runtime,
    caller,
    prepared,
    activate: false,
    person: callerTabPerson(ctx.callerScope),
    stampsActsFor: true,
    author: chatAuthorOf(ctx.callerScope)
  })
  if (!created.ok) {
    if (
      created.refusal.createAttemptRefusedBeforeCommit ||
      isDefinitiveAgentSessionCreateRefusal(created.refusal.code)
    ) {
      throw new ForkRefusedBeforeCommit(created.refusal.code, created.refusal.message)
    }
    throw new Error('agent_session_operation_unknown')
  }
  const value = created.value
  return {
    sessionId: value.sessionId,
    handle: structuredAgentSessionTabId(value.sessionId),
    fence: value.fence,
    firstMessage: value.firstMessage,
    tabId: value.tabId
  }
}

async function runFork(ctx: RpcContext, request: AgentForkRequest, admission: ForkAdmission) {
  let dispatched = false
  const dispatch = () => {
    dispatched = true
  }
  try {
    const source = await resolveAgentForkSource(ctx, request)
    if (!supportsAgentLaunch(ctx, source.agent)) {
      throw new AgentConversationRefusal(
        CODES.forkUnavailable,
        'Update the client to fork this agent.'
      )
    }
    const surface = request.surface ?? 'chat'
    const { intent, decidedMode } = await resolveUnlaunchedIntent(
      {
        agent: source.agent,
        codexProviderId: source.codexProviderId,
        surface,
        presentation: 'background',
        target: { kind: 'existing', worktree: `id:${source.workspaceId}` },
        ...(request.prompt ? { prompt: { text: request.prompt, delivery: 'submit' as const } } : {})
      },
      ctx.runtime,
      null,
      { callerRendersStructured: true }
    )
    if (
      intent.target.kind !== 'existing' ||
      intent.target.worktree !== source.workspaceId ||
      intent.target.connectionId ||
      intent.codexProviderId !== source.codexProviderId ||
      decidedMode.mode !== (surface === 'chat' ? 'structured' : 'terminal')
    ) {
      throw new AgentConversationRefusal(
        CODES.forkUnavailable,
        'This host cannot fork the conversation on the requested surface.'
      )
    }
    const opened = await openAgentLaunch({
      runtime: ctx.runtime,
      intent,
      decidedMode,
      surfaces: {
        createStructuredSession: ({ firstMessage }) =>
          createForkChat(ctx, source, admission, dispatch, firstMessage),
        createTerminalAgent: async () => {
          if (surface !== 'terminal') {
            throw new Error('Chat fork unavailable.')
          }
          return createForkTerminal(ctx, source, dispatch)
        },
        deliverTerminalPrompt: agentLaunchSurfaceFactory(ctx).deliverTerminalPrompt
      },
      onSurfacePublished: (result) => void settleQuietly(admission.record(result))
    })
    const settlement = await opened.settlement
    // A late paste failure leaves a real terminal. Return its unconfirmed receipt, never paste twice.
    const result = settlement.status === 'fulfilled' ? settlement.value : opened.surface
    await settleQuietly(admission.settle(result))
    return result
  } catch (error) {
    if (dispatched && !(error instanceof ForkRefusedBeforeCommit)) {
      throw new Error('agent_session_operation_unknown', { cause: error })
    }
    const refusal =
      error instanceof OrchestrationError
        ? error
        : isAgentSessionRefusalError(error)
          ? new OrchestrationError(error.refusal.code, error.refusal.message)
          : new OrchestrationError(
              error instanceof AgentConversationRefusal ? error.code : CODES.forkUnavailable,
              error instanceof Error ? error.message : 'This conversation could not be forked.'
            )
    await settleQuietly(admission.fail(refusal.code, refusal))
    throw refusal
  }
}

export async function forkAgentConversation(
  ctx: RpcContext,
  request: AgentForkRequest
): Promise<AgentLaunchResult> {
  requireStructuredCapability(ctx)
  if (!supportsAgentLaunch(ctx)) {
    throw new Error('agent_launch_unsupported')
  }
  const { operationId, ...fields } = request
  const fingerprint = canonicalAgentSessionDigest({ method: 'agent.fork', ...fields })
  return joinAgentLaunch(ctx, operationId, fingerprint, async () => {
    const admission = await admitAgentLaunchOperation(
      ctx,
      { operationId, target: { kind: 'existing' } },
      fingerprint
    )
    if (admission.decision === 'replay') {
      return admission.result
    }
    if (admission.decision === 'refuse') {
      throw new OrchestrationError(admission.refusal.code, admission.refusal.message)
    }
    return runFork(ctx, request, admission)
  })
}
