import { ScrollView, Text, View } from 'react-native'
import { MessageSquare } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { mobileOnboardingStylesSheet } from './mobile-onboarding-styles'
import { SheetPrimaryButton } from '../components/sheets/SheetPrimaryButton'
import { SheetSecondaryButton } from '../components/sheets/SheetSecondaryButton'
import type { MobileSessionView } from '../storage/session-view-preferences'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export type MobileOnboardingBusyChoice = MobileSessionView | null

type Props = {
  busyChoice: MobileOnboardingBusyChoice
  error: string | null
  onSessionChoice: (view: MobileSessionView) => void
}

export function MobileOnboardingPage({ busyChoice, error, onSessionChoice }: Props) {
  const colors = useMobileColors()
  const styles = useThemedStyles(mobileOnboardingStylesSheet)
  const t = useMobileTranslation()
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.pageContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.content}>
        <View style={styles.iconSurface}>
          <MessageSquare size={30} color={colors.textPrimary} />
        </View>
        <Text style={styles.title}>
          {t('onboarding.onboardingPage.sessionViewTitle', 'How should sessions open?')}
        </Text>
        <Text style={styles.body}>
          {t(
            'onboarding.onboardingPage.sessionViewLine',
            'You can change this any time in Settings → Chat.'
          )}
        </Text>
      </View>
      <View style={styles.footer}>
        {error ? (
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
        <SessionViewChoices
          busyChoice={busyChoice}
          disabled={busyChoice !== null}
          onChoice={onSessionChoice}
        />
      </View>
    </ScrollView>
  )
}

function SessionViewChoices({
  busyChoice,
  disabled,
  onChoice
}: {
  busyChoice: MobileOnboardingBusyChoice
  disabled: boolean
  onChoice: (view: MobileSessionView) => void
}) {
  const t = useMobileTranslation()
  return (
    <>
      <SheetPrimaryButton
        label={t('onboarding.onboardingPage.useChatUi', 'Use chat')}
        busy={busyChoice === 'chat'}
        disabled={disabled}
        onPress={() => onChoice('chat')}
      />
      <SheetSecondaryButton
        label={t('onboarding.onboardingPage.keepTerminal', 'Keep terminal')}
        accessibilityLabel={t(
          'onboarding.onboardingPage.openInTerminal',
          'Open sessions in the terminal'
        )}
        busy={busyChoice === 'terminal'}
        disabled={disabled}
        onPress={() => onChoice('terminal')}
      />
    </>
  )
}
