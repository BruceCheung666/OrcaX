import { useEffect, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { composioAppName } from '../../../../src/shared/composio/composio-curated-apps'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { answerMobileGoogleSetup } from '../../session/native-chat/transcript/bot-cards/mobile-google-setup-store'
import type { MobileComposio } from '../../session/native-chat/transcript/bot-cards/mobile-composio-store'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PhoneBot } from '../host-bots-operations'
import type { AccountConnectorPage, ConnectorPage } from './connector-pages'
import { MobileBotComposioConnect, MobileBotComposioFixKey } from './MobileBotComposio'
import { MobileBotComposioApp } from './MobileBotComposioApp'
import { MobileBotGoogleConnect } from './MobileBotGoogleConnect'
import { MobileBotGooglePage } from './MobileBotGooglePage'
import { MobileBotGoogleSignIn } from './MobileBotGoogleSignIn'
import type { PhoneGoogle } from './phone-google-accounts'

export type AccountPagesContext = {
  client: RpcClient | null
  bot: PhoneBot
  hostKey: string
  hostName: string
  online: boolean
  banner: ReactNode
  showToast: (message: string, durationMs?: number) => void
  onAskInChat?: ((draft: string) => void) | null
  google: PhoneGoogle
  composio: MobileComposio
}

export function MobileBotConnectorAccountPage(
  props: AccountPagesContext & {
    page: AccountConnectorPage
    setPage: Dispatch<SetStateAction<ConnectorPage>>
  }
) {
  const t = useMobileTranslation()
  const { page, setPage, bot } = props
  const list = () => setPage({ kind: 'list' })
  const connection =
    page.kind === 'composio'
      ? props.composio.connections?.connections.find(
          (entry) => entry.app === page.app && entry.label === page.label
        )
      : undefined
  // A page whose connector went (removed here or elsewhere) goes back to the list.
  const gone = page.kind === 'composio' && props.composio.connections !== null && !connection
  useEffect(() => {
    if (gone) {
      setPage({ kind: 'list' })
    }
  }, [gone, setPage])
  const scope = {
    client: props.client,
    bot,
    hostName: props.hostName,
    online: props.online,
    banner: props.banner,
    showToast: props.showToast
  }
  switch (page.kind) {
    case 'google':
      return (
        <MobileBotGooglePage
          {...scope}
          google={props.google}
          account={page.account}
          onBack={list}
          onConnect={() => setPage({ kind: 'google-connect', from: page })}
          onSignIn={(ask, account) =>
            setPage({ kind: 'google-sign-in', ask, from: { kind: 'google', account } })
          }
        />
      )
    case 'google-sign-in':
      return (
        <MobileBotGoogleSignIn
          {...scope}
          google={props.google}
          ask={page.ask}
          newApp={page.newApp === true}
          page={page}
          onClose={() => setPage(page.from)}
          onSignedIn={() =>
            setPage(
              page.next
                ? { kind: 'google-connect', from: page.from, signedIn: page.next }
                : page.from
            )
          }
        />
      )
    case 'google-connect': {
      const askInChat = props.onAskInChat
      // After the chat's setup signed in here: its step is answered once Google is on, or left off.
      const answerSetup = (on: boolean) => {
        if (page.signedIn === 'setup' && props.client) {
          void answerMobileGoogleSetup(props.client, props.hostKey, bot.id, 'step', [
            'done',
            'connect',
            ...(on ? [] : ['google-off'])
          ]).catch(() => {})
        }
      }
      return (
        <MobileBotGoogleConnect
          {...scope}
          google={props.google}
          onClose={() => {
            answerSetup(false)
            setPage(page.from)
          }}
          onOn={() => {
            answerSetup(true)
            props.showToast(t('bots.google.isOn', 'Google is on for {{name}}', { name: bot.name }))
            setPage({ kind: 'google' })
          }}
          // Back from a sign-in that left Google signed out, the page says so instead of opening it again.
          onSignIn={
            page.signedIn
              ? null
              : (ask) => setPage({ kind: 'google-sign-in', ask, from: page.from, next: 'connect' })
          }
          // An empty draft opens the bot's chat as it is, where the setup's cards carry on.
          onOpenChat={askInChat ? () => askInChat('') : null}
        />
      )
    }
    case 'composio':
      return connection ? (
        <MobileBotComposioApp
          {...scope}
          botId={bot.id}
          botName={bot.name}
          hostKey={props.hostKey}
          composio={props.composio}
          connection={{ ...connection, name: composioAppName(connection.app, connection.name) }}
          onBack={list}
        />
      ) : null
    case 'composio-connect':
      return (
        <MobileBotComposioConnect
          {...scope}
          botId={bot.id}
          hostKey={props.hostKey}
          composio={props.composio}
          app={page.app}
          onClose={() => setPage(page.from)}
          onDone={() => {
            props.showToast(
              t('bots.composio.added', '{{bot}} can now use {{app}}', {
                bot: bot.name,
                app: page.app.name
              })
            )
            list()
          }}
        />
      )
    case 'composio-key':
      return (
        <MobileBotComposioFixKey
          {...scope}
          botId={bot.id}
          hostKey={props.hostKey}
          composio={props.composio}
          onClose={list}
        />
      )
  }
}
