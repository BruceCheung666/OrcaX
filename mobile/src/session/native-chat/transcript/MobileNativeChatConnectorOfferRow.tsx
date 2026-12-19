import { Text, View } from 'react-native'
import { Check } from 'lucide-react-native'
import {
  CONNECTOR_OFFER_NAMES,
  type ConnectorOffer
} from '../../../../../src/shared/bots/bot-connector-offer'
import { useHostBotById } from '../../../bots/host-bot-store'
import { useBotPanelOpener } from '../../../bots/bot-item-open'
import {
  MobileBotCardActions,
  MobileBotCardFrame,
  MobileBotCardMeta
} from './bot-cards/MobileBotCardFrame'
import { useMobileBotOfferAnswer } from './bot-cards/use-mobile-bot-offer-answer'
import { MobileNativeChatNoticePill } from './notices/MobileNativeChatNoticePill'
import { MobileConnectorLogo } from '../../../bots/MobileConnectorSourceIcon'
import { useMobileTranslation } from '../../../i18n/use-mobile-translation'
import { typography } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { scaledType } from './messages/mobile-native-chat-message-styles'

type ConnectorCardOffer = ConnectorOffer & { source: 'google' }

export function isConnectorCardOffer(offer: ConnectorOffer): offer is ConnectorCardOffer {
  return !offer.signIn && offer.source === 'google'
}

export function MobileNativeChatConnectorOfferRow({
  offer,
  cardId,
  fontScale
}: {
  offer: ConnectorCardOffer
  cardId: string
  fontScale: number
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const bot = useHostBotById(offer.botId)
  const answer = useMobileBotOfferAnswer(offer.botId, cardId)
  const name = CONNECTOR_OFFER_NAMES[offer.source]
  const connected = bot?.google === true
  const panel = useBotPanelOpener(offer.botId)
  const openSetup = panel
    ? () => panel.open({ settings: { kind: 'google-connect', from: { kind: 'list' } } })
    : null
  const connectLabel = t('bots.connectorOffer.connect', 'Connect {{service}}', { service: name })
  const meta = (text: string) => (
    <MobileBotCardMeta fontScale={fontScale} lines={3}>
      {text}
    </MobileBotCardMeta>
  )
  return (
    <MobileBotCardFrame
      avatar={<MobileConnectorLogo source={offer.source} />}
      heading={t('bots.connectorOffer.heading', 'Connect a service')}
      title={offer.workspace ? `${name} · ${offer.workspace}` : name}
      meta={
        connected
          ? null
          : meta(
              t(
                'bots.connectorOffer.google',
                'Let the bot work in your Gmail, Calendar and Drive, and start automations on new mail.'
              )
            )
      }
      fontScale={fontScale}
    >
      {connected ? (
        <View style={styles.connected}>
          <Check size={12} color={colors.textMuted} />
          <Text style={[styles.detail, scaledType(typography.metaSize, fontScale)]}>
            {t('bots.connectorOffer.connected', 'Connected')}
          </Text>
        </View>
      ) : (
        <>
          {openSetup
            ? null
            : meta(
                t(
                  'bots.connectorOffer.onComputer',
                  'Connect it in Orca on your computer, from the card in this chat.'
                )
              )}
          {answer.error ? (
            <Text style={[styles.error, scaledType(typography.metaSize, fontScale)]}>
              {answer.error}
            </Text>
          ) : null}
          {answer.dismissed ? null : (
            <MobileBotCardActions>
              <MobileNativeChatNoticePill
                label={t('chat.botCards.offer.notNow', 'Not now')}
                disabled={!answer.ready}
                onPress={answer.dismiss}
              />
              {openSetup ? (
                <MobileNativeChatNoticePill label={connectLabel} primary onPress={openSetup} />
              ) : null}
            </MobileBotCardActions>
          )}
        </>
      )}
    </MobileBotCardFrame>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  connected: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  detail: { color: colors.textMuted },
  error: { color: colors.statusRed }
}))
