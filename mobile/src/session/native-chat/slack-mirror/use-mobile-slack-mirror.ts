import { createContext, useContext, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import type { ConnectionState } from '../../../transport/connection/connection-state'
import { startHostBotRefresh } from '../../../bots/host-bot-refresh'
import { readHostMethodReply } from '../../../host-screen/sidebar-feed/host-sidebar-feed-operations'
import { slackMirrorAvailable } from '../../../../../src/shared/connectors/slack-mirror-state'
import { slackMirrorLinksRead, type MobileSlackMirrorLink } from './mobile-slack-mirror-operations'

export const MobileSlackMirrorContext = createContext<MobileSlackMirrorLink | null>(null)

export function useMobileSlackMirrorContext(): MobileSlackMirrorLink | null {
  return useContext(MobileSlackMirrorContext)
}

export function useMobileSlackMirror(
  bot: { id: string; folderWorkspaceId: string } | null,
  client: RpcClient | null,
  connState: ConnectionState,
  sessionId: string | null
): MobileSlackMirrorLink | null {
  const [history, setHistory] = useState<{
    client: RpcClient
    folderId: string
    link: MobileSlackMirrorLink
  } | null>(null)
  const folderId = bot?.folderWorkspaceId ?? null
  const botId = bot?.id ?? null
  useEffect(() => {
    if (!client || !folderId || !botId || !sessionId || connState !== 'connected') {
      setHistory(null)
      return
    }
    let current = true
    let listed = false
    const read = (): void => {
      void slackMirrorLinksRead
        .request(client)
        .then((reply) => {
          const answer = readHostMethodReply(reply, slackMirrorLinksRead.interpret)
          if (!current || answer.kind !== 'answered') {
            return
          }
          listed = true
          const found = (answer.value[folderId] ?? []).find(
            (entry) =>
              entry.sessionId === sessionId &&
              entry.bot.botId === botId &&
              slackMirrorAvailable(entry)
          )
          setHistory(found ? { client, folderId, link: found } : null)
        })
        .catch(() => {})
    }
    const stop = startHostBotRefresh({
      client,
      appState: AppState,
      refresh: read,
      listed: () => listed,
      interest: () => ({ botId, kinds: ['threads'] })
    })
    return () => {
      current = false
      stop()
    }
  }, [client, folderId, botId, sessionId, connState])
  return history?.client === client &&
    history.folderId === folderId &&
    history.link.bot.botId === botId &&
    history.link.sessionId === sessionId &&
    connState === 'connected'
    ? history.link
    : null
}
