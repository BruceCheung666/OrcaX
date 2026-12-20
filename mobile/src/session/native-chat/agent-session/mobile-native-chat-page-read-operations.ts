import type { NativeChatTranscriptPage } from '../../../../../src/shared/native-chat/transcript/streaming/native-chat-transcript-frames'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../../../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../../../transport/rpc/rpc-operation-result-reader'
import { sessionForwardedReplySchema } from '../../../transport/rpc/rpc-uninterpreted-reply-schemas'

// Retain the live window on refusal and let the caller offer retry; read the whole legacy error/window union before selecting messages.
export const nativeChatSessionPageRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'nativeChat.read-session-page-or-skip',
    method: 'nativeChat.readSession',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant('native-chat-session-page', sessionForwardedReplySchema)
  })
)

const PAGE = 60
export const MAX_MESSAGES = 2000

export function nextPageWindow(limit: number, listLength: number) {
  // Live output grows the list past the last read, so the next page counts from what is held.
  const held = Math.max(limit, listLength)
  const nextLimit = Math.min(held + PAGE, MAX_MESSAGES)
  return nextLimit > held ? { nextLimit, pageLimit: nextLimit - held } : null
}

type ReadSessionResult =
  | (Pick<NativeChatTranscriptPage, 'messages'> &
      Partial<Pick<NativeChatTranscriptPage, 'hasMore' | 'beforeOffset'>>)
  | { error: string }

export async function readMobileTranscriptPage(
  client: RpcClient,
  args: {
    agent: string
    sessionId: string
    codexProviderId?: string
    beforeOffset: number | null
    nextLimit: number
    pageLimit: number
    timeoutMs: number
    transcriptPath: string | null
  }
) {
  const {
    agent,
    sessionId,
    codexProviderId,
    beforeOffset,
    nextLimit,
    pageLimit,
    transcriptPath,
    timeoutMs
  } = args
  const response = await nativeChatSessionPageRead.request(
    client,
    {
      agent,
      ...(codexProviderId ? { codexProviderId } : {}),
      sessionId,
      limit: beforeOffset === null ? nextLimit : pageLimit,
      capabilities: { transcriptSourceOrder: 1 },
      ...(beforeOffset === null ? {} : { beforeOffset }),
      ...(transcriptPath ? { transcriptPath } : {})
    },
    { timeoutMs, budgetSpansConnect: true }
  )
  const accepted = nativeChatSessionPageRead.interpret(response)
  // Accepted legacy-union replies may be absent/null; validate before using the in operator.
  const payload = accepted.accepted ? accepted.value : null
  if (payload === null || typeof payload !== 'object') {
    return null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: main cast this payload unread; the reader hands back the same result.
  const result = payload as ReadSessionResult
  if ('error' in result) {
    return null
  }
  return result
}

export function mergeMobileTranscriptPage(
  page: { nextLimit: number; pageLimit: number },
  beforeOffset: number | null,
  result: Exclude<ReadSessionResult, { error: string }>,
  live: ReadonlyArray<NativeChatTranscriptPage['messages'][number]>
) {
  if (beforeOffset !== null && result.beforeOffset != null) {
    return {
      messages: [...result.messages, ...live],
      beforeOffset: result.beforeOffset,
      more:
        page.nextLimit < MAX_MESSAGES &&
        (result.hasMore ?? result.messages.length >= page.pageLimit)
    }
  }
  // Legacy hosts return a growing tail. Preserve rows streamed during the read.
  const after = live.findIndex((message) => message.id === result.messages.at(-1)?.id)
  return {
    messages: after === -1 ? result.messages : [...result.messages, ...live.slice(after + 1)],
    beforeOffset,
    more: result.messages.length >= page.nextLimit
  }
}
