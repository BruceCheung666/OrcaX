import { requireChatCodexProvider } from '../launch/codex-third-party-process'
import type { StructuredAgentSessionAdapter as SessionAdapter } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import { dispatchCodexTurn } from './codex-structured-turn-start'
import * as messageOptions from './codex-structured-message-options'
import * as requestEndWait from './codex-request-end-wait'
import type {
  CodexSession,
  CodexStructuredSessionAdapterDeps
} from '../session-lifecycle/codex-structured-session-state'

export async function dispatchCodexSessionMessage(
  input: Parameters<SessionAdapter['dispatch']>[0],
  session: CodexSession,
  sessions: ReadonlyMap<string, CodexSession>,
  deps: CodexStructuredSessionAdapterDeps
): ReturnType<SessionAdapter['dispatch']> {
  let providerDefaultEffort: ((model?: string) => string | undefined) | undefined
  if (session.codexProviderId) {
    const provider = requireChatCodexProvider(
      deps.codexProviderSettings,
      session.codexProviderId,
      input.executionOptions?.model ?? session.options.get('model') ?? session.reportedOptions.model
    )
    providerDefaultEffort = (model) =>
      provider.modelCapabilities?.find((row) => row.id === (model ?? provider.model))?.defaultEffort
  }
  session.dispatchPending = true
  try {
    const prepared = await messageOptions.prepareCodexMessageDispatch(
      session,
      input,
      () => sessions.get(input.sessionId) === session
    )
    const outcome = await dispatchCodexTurn(
      session,
      { ...prepared, providerDefaultEffort },
      deps.requestTimeoutMs
    )
    deps.onEvent?.({
      type: 'options-reported',
      sessionId: input.sessionId,
      fence: session.fence,
      acquisitionGeneration: session.acquisitionGeneration,
      reportedOptions: {
        model: '',
        reportedPermissionMode: session.reportedOptions.reportedPermissionMode
      }
    })
    return outcome
  } finally {
    session.dispatchPending = false
    requestEndWait.settleCodexRequestEndWaiters(session)
  }
}
