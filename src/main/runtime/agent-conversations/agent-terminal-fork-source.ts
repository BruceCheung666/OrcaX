import {
  AGENT_CONVERSATION_REFUSAL_CODES as CODES,
  AGENT_READ_DEFAULT_LIMIT
} from '#shared/agent-conversations/agent-conversation-contracts'
import { isCodexAgent } from '#shared/agent-launch/catalog/agent-destination'
import { agentJournalItemKey } from '#shared/agent-session/journal/agent-session-journal-item-key'
import {
  accountCodexProviderId,
  isLegacyAgentSessionAccountHome
} from '#shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { agentHookServer } from '../../agent-hooks/server/agent-hook-server'
import { assertCodexHistoryResume } from '../../ai-vault/discovery/codex-provider-history'
import { findResumeOwnership } from '../../ai-vault/structured-sessions/structured-session-ownership'
import { readAdoptedTranscriptHeadIdentity } from '../../native-chat/agent-session-journal/history-import/adopted-transcript-source'
import { adoptedSourceFolder } from '../../native-chat/agent-session-journal/history-import/adopted-source-folder'
import type { ConversationCopyLaunch } from '../../native-chat/agent-session-wire/providers/structured-agent-session-conversation-copy-input'
import { structuredAgentRuntimeMetadata } from '../agent-session/installation/structured-agent-runtime-metadata'
import { resolveHostStructuredAgentLaunchEnvironment } from '../agent-session/launch/structured-agent-launch-support'
import { findStructuredAgentSessionAdoptionTranscript } from '../agent-session/ownership/structured-agent-session-adoption-transcript'
import type { RpcContext } from '../rpc/core'
import {
  requireInstalledStructuredHost,
  requireStructuredAgentAudience
} from '../rpc/methods/structured-sessions/creation/structured-agent-session-gate'
import {
  readLocalTranscriptSourceIdentity,
  readLocalTranscriptPathBoundaryCheckpoint
} from '../orchestration/workers/transcripts/worker-transcript-local-checkpoint'
import { terminalForkOptions } from './agent-terminal-fork-options'
import { readVerifiedTerminalTranscript } from './agent-conversation-read'
import { AgentConversationRefusal } from './agent-conversation-refusal'

function terminalForkAgent(value: unknown): value is 'claude' | 'codex' | 'codex-third-party' {
  return value === 'claude' || isCodexAgent(value)
}

function unavailable() {
  return new AgentConversationRefusal(
    CODES.terminalUnsupported,
    'Forking a terminal requires one open, idle Claude or Codex agent with a verified, completed reply on this host.'
  )
}

export async function resolveTerminalForkSource(ctx: RpcContext, orcaSessionId: string) {
  const { runtime } = ctx
  const places = await agentHookServer.terminalAgentPlaces(orcaSessionId)
  if (places?.length !== 1 || !places[0].worktreeId) {
    throw unavailable()
  }
  const { paneKey } = places[0]
  const workspaceId = places[0].worktreeId
  const status = () => {
    const rows = agentHookServer.getPublicStatusSnapshotForPane(paneKey)
    const row = rows[0]
    if (
      rows.length !== 1 ||
      !row ||
      row.worktreeId !== workspaceId ||
      row.orcaSessionId !== orcaSessionId ||
      row.structuredHost ||
      row.paneSleep ||
      row.connectionId ||
      row.executionHost === 'shared' ||
      row.restoredUnconfirmed ||
      row.interrupted ||
      row.state !== 'done' ||
      row.providerSession?.key !== 'session_id' ||
      runtime.parts.chatHost.getStructuredAgentCliSourceRoute({ workspaceId, paneKey }) !==
        'native-local'
    ) {
      throw unavailable()
    }
    return row
  }
  const original = status()
  const { agentType: agent, codexProviderId } = original
  if (!terminalForkAgent(agent)) {
    throw unavailable()
  }
  requireStructuredAgentAudience(ctx, agent)
  const { source, transcript, state } = await readVerifiedTerminalTranscript(
    ctx,
    orcaSessionId,
    AGENT_READ_DEFAULT_LIMIT
  )
  const { key, providerSession } = source
  const providerSessionId = providerSession.id
  if (
    state !== 'done' ||
    key.executionHost !== LOCAL_EXECUTION_HOST_ID ||
    key.wslDistro ||
    key.agent !== agent ||
    key.codexProviderId !== codexProviderId ||
    key.providerSessionId !== providerSessionId ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(providerSessionId) ||
    providerSession.key !== 'session_id' ||
    transcript.turn?.replyIndex === undefined
  ) {
    throw unavailable()
  }
  const requireCurrent = () => {
    const row = status()
    if (
      row.receivedAt !== original.receivedAt ||
      row.executionId !== original.executionId ||
      row.agentType !== agent ||
      row.codexProviderId !== codexProviderId ||
      row.providerSession?.id !== providerSessionId ||
      row.providerSession.transcriptPath !== providerSession.transcriptPath
    ) {
      throw unavailable()
    }
  }
  requireCurrent()
  const worktree = `id:${workspaceId}`
  const workspace = await runtime.parts.catalog.resolveTerminalWorkspaceLaunchScope(
    worktree,
    undefined,
    {
      readOnly: true
    }
  )
  const transcriptImport = structuredAgentRuntimeMetadata(agent)?.transcriptImport
  if (!transcriptImport || workspace.id !== workspaceId || workspace.connectionId) {
    throw unavailable()
  }
  const host = await requireInstalledStructuredHost(ctx)
  const settings = runtime.parts.host.requireStore().getSettings()
  const { adoption } = await findStructuredAgentSessionAdoptionTranscript({
    agent,
    settings,
    transcriptImport,
    providerSessionId,
    selectedAccountHome: await runtime.parts.chatHost.resolveStructuredAgentAccountHome(
      agent,
      'read',
      {
        worktree,
        codexProviderId
      }
    ),
    launchEnv: await resolveHostStructuredAgentLaunchEnvironment(agent, settings),
    workspaceCwd: workspace.path,
    resolveTranscriptSource: () => ({ kind: 'matched', transcriptPath: transcript.filePath })
  })
  const { accountHome, transcriptPath: filePath } = adoption
  const verifyTranscript = async () => {
    const file = await readLocalTranscriptSourceIdentity(filePath)
    if (
      !file ||
      file.fingerprint !== transcript.sourceFingerprint ||
      file.size !== transcript.nextOffset ||
      (await readLocalTranscriptPathBoundaryCheckpoint(filePath, file, transcript.nextOffset)) !==
        transcript.boundaryCheckpoint
    ) {
      throw unavailable()
    }
    requireCurrent()
  }
  await verifyTranscript()
  const head = await readAdoptedTranscriptHeadIdentity({
    agent,
    filePath,
    source: { providerSessionId, codexProviderId, workspaceCwd: workspace.path }
  })
  const cwd = await adoptedSourceFolder(
    workspace.path,
    head.cwd ?? providerSession.cwd ?? workspace.path,
    undefined,
    agent
  )
  if (
    !cwd ||
    head.sessionId !== providerSessionId ||
    accountCodexProviderId(accountHome) !== codexProviderId ||
    (agent === 'codex' && !isLegacyAgentSessionAccountHome(accountHome))
  ) {
    throw unavailable()
  }
  const cliForkSource = {
    agent,
    sourceAgent: agent,
    codexProviderId,
    filePath,
    sessionId: providerSessionId,
    cwd,
    codexHome:
      agent === 'codex' && isLegacyAgentSessionAccountHome(accountHome) ? accountHome.path : null,
    executionHostPlatform: process.platform
  }
  await assertCodexHistoryResume({ ...cliForkSource, executionHostId: LOCAL_EXECUTION_HOST_ID })
  const record: ConversationCopyLaunch = {
    provider: agent,
    codexProviderId,
    accountHome,
    options: terminalForkOptions({
      runtime,
      workspace,
      paneKey,
      agent,
      model: original.model,
      launchToken: original.launchToken,
      providerSession
    }),
    launchDirectory: cwd,
    location: {
      workspaceId,
      workspaceKind: workspace.folderWorkspace ? 'folder' : 'git-worktree',
      executionHostId: LOCAL_EXECUTION_HOST_ID,
      wslDistro: null
    }
  }
  const uuid = transcript.messages[transcript.turn.replyIndex]?.id
  const turnId = transcript.turn.turnId
  const checkpoint =
    agent === 'claude' && uuid
      ? {
          settled: true,
          throughMessage: { sessionId: providerSessionId, uuid },
          selectedItemId: agentJournalItemKey({
            provider: 'claude',
            sessionId: providerSessionId,
            uuid
          })
        }
      : isCodexAgent(agent) && turnId
        ? {
            settled: true,
            turnId,
            selectedItemId: agentJournalItemKey({
              provider: 'codex',
              threadId: providerSessionId,
              turnId,
              ordinal: 0
            })
          }
        : null
  const copyForChat = async (targetSessionId: string) => {
    await verifyTranscript()
    if (!checkpoint || !host.deps.adapter.copyConversation) {
      throw unavailable()
    }
    const copy = await host.deps.adapter.copyConversation({
      identity: {
        sessionId: orcaSessionId,
        workspaceId,
        hostId: LOCAL_EXECUTION_HOST_ID,
        agent,
        codexProviderId,
        providerHandle: null
      },
      targetSessionId,
      providerSessionId,
      accountHome,
      checkpoint,
      record
    })
    if (
      !copy.sessionId.trim() ||
      copy.sessionId === providerSessionId ||
      findResumeOwnership({
        agent,
        codexProviderId,
        sessionId: copy.sessionId,
        filePath: copy.filePath ?? ''
      })
    ) {
      throw unavailable()
    }
    requireCurrent()
    return copy.sessionId
  }
  requireCurrent()
  return {
    kind: 'terminal' as const,
    agent,
    workspaceId,
    host,
    codexProviderId,
    record,
    cliForkSource,
    verifyTranscript,
    copyForChat,
    requireCurrent
  }
}
