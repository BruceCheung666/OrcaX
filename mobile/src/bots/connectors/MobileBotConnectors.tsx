import { useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react-native'
import { ListRow, LIST_LEADING_INSET } from '../../components/list/ListGroup'
import { SheetHeader } from '../../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { useBackClaim } from '../../navigation/use-back-claim'
import {
  rereadMobileComposio,
  useMobileComposio
} from '../../session/native-chat/transcript/bot-cards/mobile-composio-store'
import { SettingsSection } from '../../settings/settings-screen-frame'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { PhoneBot } from '../host-bots-operations'
import { useMobileBotWebhookSettings } from '../webhooks/MobileBotWebhooks'
import { MobileBotConnectorsAddPage } from './MobileBotConnectorsAddPage'
import { connectorPageDepth, connectorPageLevel, type ConnectorPage } from './connector-pages'
import type { SettingsFeature } from '../MobileBotSettingsRoot'
import { MobileBotConnectorAccountPage } from './MobileBotConnectorAccountPages'
import { usePhoneGoogleStatus } from './phone-google-accounts'
import { connectorNames, connectorRows } from './connector-entry-rows'
import { MobileBotConnectorToolPages } from './MobileBotConnectorToolPages'
import { useBotToolsPage } from '../tools/use-bot-tools-page'
import { PushLevels } from '../../components/bottom-drawer/BottomDrawer'

type ConnectorsContext = {
  client: RpcClient | null
  routeBot: { reads: number; bot: PhoneBot; hostKey: string }
  showToast: (message: string, durationMs?: number) => void
  online: boolean
  hostName: string
  onAskInChat?: ((draft: string) => void) | null
}

type ConnectorsActions = {
  /** The page Connectors opens on, from outside Settings; read as it mounts. */
  initialPage?: ConnectorPage
}

type Page = ConnectorPage

/** The Settings row and, while open, the page that replaces Settings (or Webhooks, opened from it). */
export function useMobileBotConnectorSettings(
  settings: ConnectorsContext,
  banner: ReactNode,
  actions: ConnectorsActions
): SettingsFeature {
  const t = useMobileTranslation()
  // The page Connectors mounts on, while open.
  const [open, setOpen] = useState<ConnectorPage | null>(actions.initialPage ?? null)
  const webhooks = useMobileBotWebhookSettings(settings, banner)
  if (webhooks.page) {
    return { rows: [], page: webhooks.page }
  }
  const names = connectorNames(settings.routeBot.bot, webhooks.row !== null, t)
  const row = (
    <ListRow
      title={t('settings.bots.connectors', 'Connectors')}
      subtitle={names.length > 0 ? names.join(', ') : undefined}
      subtitleLines={1}
      navigates
      onPress={() => setOpen({ kind: 'list' })}
    />
  )
  return {
    // Access's first row, as on the desktop.
    rows: [{ key: 'connectors', group: 'access', node: row }],
    page: open ? (
      <ConnectorsPage
        {...settings}
        {...actions}
        banner={banner}
        webhooksRow={webhooks.row}
        initialPage={open}
        onBack={() => setOpen(null)}
      />
    ) : null
  }
}

function ConnectorsPage(
  props: ConnectorsContext &
    ConnectorsActions & { banner: ReactNode; webhooksRow: ReactNode; onBack: () => void }
) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { bot, reads, hostKey } = props.routeBot
  const [page, setPage] = useState<Page>(props.initialPage ?? { kind: 'list' })
  useBackClaim(
    page.kind === 'list'
      ? () => {
          props.onBack()
          return true
        }
      : null
  )
  const google = usePhoneGoogleStatus(
    props.client,
    hostKey,
    bot.google === true || page.kind.startsWith('google'),
    reads
  )
  const composio = useMobileComposio(props.client, hostKey, bot.id)
  // Only the apps' URL servers are checked, as the desktop's Connectors does.
  const tools = useBotToolsPage(props.client, bot.id, 'apps', reads, hostKey)
  // Each connector page slides in over the one it opened from.
  const levelNode = (): ReactNode => {
    if (page.kind === 'tool' || page.kind === 'add-tool') {
      return (
        <MobileBotConnectorToolPages
          page={page}
          setPage={setPage}
          client={props.client}
          bot={bot}
          tools={tools}
          hostName={props.hostName}
          online={props.online}
          banner={props.banner}
          showToast={props.showToast}
        />
      )
    }
    if (page.kind !== 'list' && page.kind !== 'add') {
      return (
        <MobileBotConnectorAccountPage
          page={page}
          setPage={setPage}
          client={props.client}
          bot={bot}
          hostKey={hostKey}
          hostName={props.hostName}
          online={props.online}
          banner={props.banner}
          showToast={props.showToast}
          onAskInChat={props.onAskInChat}
          google={google}
          composio={composio}
        />
      )
    }
    if (page.kind === 'add') {
      return (
        <MobileBotConnectorsAddPage
          client={props.client}
          bot={bot}
          online={props.online}
          banner={props.banner}
          page={page}
          setPage={setPage}
          tools={tools}
          composio={composio}
          hasWebhooks={props.webhooksRow !== null}
          onAskInChat={props.onAskInChat}
        />
      )
    }

    const rows = connectorRows({
      bot,
      googleEmails: (google.status?.accounts ?? []).map((account) => account.email),
      composio,
      tools: tools.tools ? { own: tools.tools.own, problems: tools.problems } : null,
      webhooksRow: props.webhooksRow,
      rereadComposio: () => rereadMobileComposio(hostKey, bot.id),
      hostName: props.hostName,
      online: props.online,
      setPage,
      t,
      colors
    })
    return (
      <>
        <SheetHeader
          title={t('settings.bots.connectors', 'Connectors')}
          onBack={{ label: t('bots.lookAround.back', 'Back to Settings'), onPress: props.onBack }}
        />
        {props.banner}
        <SettingsSection first separatorInset={LIST_LEADING_INSET}>
          {rows}
          <ListRow
            key="add"
            leading={<Plus size={18} color={colors.textMuted} />}
            title={t('settings.bots.addConnector', 'Add a connector')}
            onPress={() => setPage({ kind: 'add' })}
          />
        </SettingsSection>
      </>
    )
  }
  return (
    <PushLevels level={connectorPageLevel(page)} depth={connectorPageDepth(page)}>
      {levelNode()}
    </PushLevels>
  )
}
