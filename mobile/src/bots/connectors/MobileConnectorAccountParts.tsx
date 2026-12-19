import { ActivityIndicator } from 'react-native'
import { ArrowUpRight } from 'lucide-react-native'
import { ListRow } from '../../components/list/ListGroup'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { SettingsSection } from '../../settings/settings-screen-frame'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

export function ConnectorHandoff(props: {
  hostName: string
  /** What to do there, e.g. pick the workspace and choose Authorize. */
  message: string
  /** Said once the wait has run long. */
  stuck?: string | null
  /** Shows the sign-in on this phone; null where the host can't stream it here. */
  onOpenPage: (() => void) | null
  /** The page is in this phone's own browser, not on the host. */
  here?: boolean
}) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  return (
    <SettingsSection
      first
      footer={props.stuck ?? t('bots.connect.updatesWhenDone', 'This updates when you finish.')}
    >
      <ListRow
        leading={<ActivityIndicator size="small" color={colors.textSecondary} />}
        title={
          props.here
            ? t('bots.connect.waitingSignIn', 'Waiting for sign-in in your browser')
            : t('bots.connect.continueOn', 'Continue on {{host}}', { host: props.hostName })
        }
        wrapTitle
        subtitle={props.message}
      />
      {props.onOpenPage ? (
        <ListRow
          leading={<ArrowUpRight size={18} color={colors.accentBlue} />}
          accent
          title={t('bots.connect.openSignInPage', 'Open sign-in page')}
          accessibilityRole="link"
          onPress={props.onOpenPage}
        />
      ) : null}
    </SettingsSection>
  )
}
