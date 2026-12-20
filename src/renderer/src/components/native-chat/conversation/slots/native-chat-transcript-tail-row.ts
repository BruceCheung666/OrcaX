import type { NativeChatAwaitingInput } from '../../../../../../shared/native-chat/transcript/turns/native-chat-terminal-turn'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { AgentJournalSubmission } from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { useContext, useMemo } from 'react'
import { NativeChatCodexProviders } from '../../native-chat-codex-provider-names'
import {
  nativeChatLiveTurnAnswered,
  nativeChatUnansweredPrompt
} from '../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { NativeChatDeliveryNotice } from '../../messages/rows/NativeChatMessageRow'
import type { useNativeChatShownRows } from './use-native-chat-shown-rows'

function waitingTargetAgent(
  id: string,
  deliveryNotices: ReadonlyMap<string, NativeChatDeliveryNotice> | undefined,
  journalSubmissions: readonly AgentJournalSubmission[] | undefined
): { agent: AgentType; codexProviderId?: string } | undefined {
  const notice = deliveryNotices?.get(id)
  if (notice?.targetAgent) {
    return { agent: notice.targetAgent, codexProviderId: notice.codexProviderId }
  }
  if (!journalSubmissions) {
    return undefined
  }
  for (let i = journalSubmissions.length - 1; i >= 0; i -= 1) {
    const submission = journalSubmissions[i]!
    if (agentJournalSubmissionKey(submission.clientMessageId) === id) {
      return submission.targetSelection
    }
  }
  return undefined
}

/** The transcript's last line and the agent it names until the turn's first output; `delivering` until that agent takes the message. */
export function transcriptTailRow(
  isWorking: boolean,
  awaitingInput: NativeChatAwaitingInput | null,
  input: {
    rows: readonly NativeChatMessage[]
    /** useNativeChatLiveTurnAnswered */
    liveTurnAnswered: boolean
    liveTurnKey: string | undefined
    deliveryNotices: ReadonlyMap<string, NativeChatDeliveryNotice> | undefined
    journalSubmissions?: readonly AgentJournalSubmission[]
    inSubagent: boolean
    agent: AgentType
    codexProviderId?: string
    providerNames?: ReadonlyMap<string, string>
  }
): {
  tailRow: 'awaiting-input' | 'activity' | null
  waitingFor: string | null
  delivering: boolean
} {
  if (awaitingInput === 'unshown') {
    return { tailRow: 'awaiting-input', waitingFor: null, delivering: false }
  }
  // Refused, or a terminal echo no longer in flight (its write unconfirmed): never waited on.
  const failed = (row: NativeChatMessage) => {
    const notice = input.deliveryNotices?.get(row.id)
    return notice?.text !== undefined || (row.pendingSend === 'active' && notice?.sending !== true)
  }
  const prompt = input.inSubagent
    ? undefined
    : nativeChatUnansweredPrompt(input.rows, input.liveTurnAnswered, failed)
  // As t3code's isSendBusy: a send the host has not taken yet already works the chat.
  const sendBusy = prompt !== undefined && input.deliveryNotices?.get(prompt.id)?.sending === true
  if ((!isWorking && !sendBusy) || awaitingInput !== null) {
    return { tailRow: null, waitingFor: null, delivering: false }
  }
  const opener = input.liveTurnKey ?? prompt?.id
  const targetAgent =
    prompt === undefined
      ? undefined
      : ((opener !== undefined
          ? waitingTargetAgent(opener, input.deliveryNotices, input.journalSubmissions)
          : undefined) ??
        (prompt.id !== opener
          ? waitingTargetAgent(prompt.id, input.deliveryNotices, input.journalSubmissions)
          : undefined))
  return {
    tailRow: 'activity',
    waitingFor: prompt
      ? structuredAgentLabel(
          targetAgent?.agent ?? input.agent,
          targetAgent ? targetAgent.codexProviderId : input.codexProviderId,
          input.providerNames
        )
      : null,
    // The live turn's opener decides: a later send behind a taken turn waits on its agent.
    delivering: sendBusy && input.deliveryNotices?.get(opener ?? '')?.sending === true
  }
}

/** Read from the saved rows, whose turn keys hold while a reply streams, so a streamed frame reads no rows. */
export function useNativeChatLiveTurnAnswered(
  savedRows: readonly Pick<NativeChatMessage, 'role'>[],
  turnKeys: readonly (string | undefined)[],
  liveTurnKey: string | undefined
): boolean {
  return useMemo(
    () => nativeChatLiveTurnAnswered(savedRows, liveTurnKey, turnKeys),
    [savedRows, turnKeys, liveTurnKey]
  )
}

/** The tail line for the shown rows; the live turn's output is found once per saved-rows change. */
export function useNativeChatTranscriptTail(
  isWorking: boolean,
  awaitingInput: NativeChatAwaitingInput | null,
  input: {
    shown: ReturnType<typeof useNativeChatShownRows>
    liveTurnKey: string | undefined
    deliveryNotices: ReadonlyMap<string, NativeChatDeliveryNotice> | undefined
    journalSubmissions?: readonly AgentJournalSubmission[]
    inSubagent: boolean
    agent: AgentType
  }
): ReturnType<typeof transcriptTailRow> {
  const { messages: rows, structureMessages, turnKeys } = input.shown
  const liveTurnAnswered = useNativeChatLiveTurnAnswered(
    structureMessages ?? rows,
    turnKeys,
    input.liveTurnKey
  )
  const { codexProviderId, names } = useContext(NativeChatCodexProviders)
  return transcriptTailRow(isWorking, awaitingInput, {
    ...input,
    rows,
    liveTurnAnswered,
    codexProviderId,
    providerNames: names
  })
}
