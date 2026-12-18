import { randomUUID } from 'node:crypto'
import { readCallerPaneKey } from '../../shared/agent-hook-listener/transport/agent-hook-scrub-safe-env'
import { readInjectedAgentSessionId } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { CONNECTOR_REPLY_MAX_FILES } from '../../shared/connector-action-contract'
import type { CommandHandler } from '../dispatch/dispatch'
import { getPresentNonBlankRepeatedStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { localFile } from '../arguments/connector-files'
import { readMessageText } from '../arguments/message-text'

type ConnectorReply = {
  status: 'posted' | 'queued'
  place?: string
  local?: true
  files?: number
  posts?: number
  notices?: string[]
}

type ReplyCaller = { paneKey: string } | { sessionId: string }

function replyCaller(): ReplyCaller {
  const paneKey = readCallerPaneKey(process.env)
  // A native chat's agent has no pane; its session id names the chat.
  const sessionId = readInjectedAgentSessionId()
  if (paneKey) {
    return { paneKey }
  }
  if (sessionId) {
    return { sessionId }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    'Run this from a bot chat linked to a local messaging account.'
  )
}

export const BOT_REPLY_HANDLERS: Record<string, CommandHandler> = {
  'bot reply': async ({ flags, client, json, cwd }) => {
    const caller = replyCaller()
    const text = await readMessageText(flags, cwd, false)
    const paths = getPresentNonBlankRepeatedStringFlag(flags, 'file')
    if (!text && !paths.length) {
      throw new RuntimeClientError('invalid_argument', 'Give --text, --text-file or --file.')
    }
    if (paths.length > CONNECTOR_REPLY_MAX_FILES) {
      throw new RuntimeClientError(
        'invalid_argument',
        `A reply takes up to ${CONNECTOR_REPLY_MAX_FILES} files.`
      )
    }
    if (paths.length && !readInjectedAgentSessionId()) {
      throw new RuntimeClientError('invalid_argument', "Use --file from a bot's chat.")
    }
    const files = await Promise.all(
      paths.map(async (path) => {
        const found = await localFile(cwd, path)
        return { path: found.path, name: found.name }
      })
    )
    const envelope = await client.call<ConnectorReply>(
      'connector.reply',
      {
        ...caller,
        replyId: randomUUID(),
        ...(text ? { text } : {}),
        ...(files.length ? { files } : {})
      },
      { timeoutMs: files.length ? 600_000 : 180_000 }
    )
    const reply = envelope.result
    const result = files.length
      ? { attached: { ...reply, files: files.length, posts: reply.posts ?? files.length } }
      : { reply }
    const where = reply.place ?? 'the conversation'
    const status = reply.status === 'posted' ? `Posted to ${where}.` : `Queued for ${where}.`
    printResult({ ...envelope, result }, json, () => [status, ...(reply.notices ?? [])].join('\n'))
  }
}
