import {
  agentSessionLeasePossiblyWriting,
  listStructuredProviderSessionOwnership
} from '../../native-chat/agent-session-wire/host/structured-provider-session-ownership'
import {
  keysMayMatch,
  terminalConversationKey
} from '../../native-chat/conversation-adoption/structured-conversation-key'

import type { RefusedPaneResume } from '#shared/agent-status/contracts/agent-status-ipc-payload'
import type { AdmissionRuntime, ResumeSpawnAdmission } from './saved-resume-admission'

export async function judgeResumes(
  runtime: AdmissionRuntime,
  resumes: readonly [RefusedPaneResume, ...RefusedPaneResume[]],
  paneKey: string | null
): Promise<ResumeSpawnAdmission> {
  if (paneKey && (await runtime.parts.chats.mayRunInAnotherTerminal(resumes[0], paneKey))) {
    return { verdict: 'unverifiable', refused: resumes[0] }
  }
  const keysOf = ({ agent, providerSession, codexProviderId }: RefusedPaneResume) =>
    [providerSession.id, providerSession.transcriptPath].flatMap((id) =>
      id?.trim() ? [terminalConversationKey(agent, id, codexProviderId)] : []
    )
  let store: Awaited<ReturnType<AdmissionRuntime['parts']['host']['openAgentSessionRecordStore']>>
  try {
    store = await runtime.parts.host.openAgentSessionRecordStore()
  } catch (error) {
    console.warn(
      "[pty] native chat records unreadable; cannot tell whether a resume is a chat's",
      error
    )
    return { verdict: 'unverifiable', refused: resumes[0] }
  }
  const heads = listStructuredProviderSessionOwnership(store.listConversations()).filter(
    (holding) => holding.role === 'head'
  )
  const tabs = store.getVisibleSessionTabIndex()
  for (const refused of resumes) {
    const holders = heads.filter((holding) =>
      keysOf(refused).some((key) => keysMayMatch(holding.key, key))
    )
    if (holders.some(agentSessionLeasePossiblyWriting)) {
      return { verdict: 'chat-writing', refused }
    }
    if (holders.length > 0 && (!tabs || !tabs.present)) {
      return { verdict: 'unverifiable', refused }
    }
    if (tabs && holders.some((holding) => tabs.sessionIds.includes(holding.sessionId))) {
      return { verdict: 'chat-home', refused }
    }
  }
  return { verdict: 'admitted', refused: resumes[0] }
}
