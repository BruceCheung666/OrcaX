import { Webhook } from 'lucide-react-native'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { MobileBotCardFrame, MobileBotCardMeta } from './MobileBotCardFrame'

/** Older transcripts can still contain webhook directives and Composio triggers. */
export function MobileBotWebhookCard({
  triggerName,
  fontScale
}: {
  triggerName?: string
  fontScale: number
}): React.JSX.Element {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  return (
    <MobileBotCardFrame
      avatar={<Webhook size={14} color={colors.textMuted} />}
      title={triggerName ?? t('chat.botCards.webhook.title', 'Webhook')}
      fontScale={fontScale}
      meta={
        <MobileBotCardMeta fontScale={fontScale} lines={3}>
          {t('bots.webhooks.errors.unavailable', 'This version of OrcaX doesn’t support webhooks.')}
        </MobileBotCardMeta>
      }
    />
  )
}
