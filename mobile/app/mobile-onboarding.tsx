import { APP_DISPLAY_NAME } from '../../src/shared/app-lifecycle/identity/app-identity'
import { useCallback, useRef, useState } from 'react'
import { BackHandler, Text, View } from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { SafeAreaView } from 'react-native-safe-area-context'
import { OrcaLogo } from '../src/components/icons/OrcaLogo'
import {
  MobileOnboardingPage,
  type MobileOnboardingBusyChoice
} from '../src/onboarding/MobileOnboardingPage'
import { mobileOnboardingStylesSheet } from '../src/onboarding/mobile-onboarding-styles'
import {
  saveDefaultSessionView,
  type MobileSessionView
} from '../src/storage/session-view-preferences'
import { useMobileTranslation } from '../src/i18n/use-mobile-translation'
import { useThemedStyles } from '../src/theme/themed-styles'

export default function MobileOnboardingScreen() {
  const { hostId: param } = useLocalSearchParams<{ hostId?: string | string[] }>()
  const hostId = Array.isArray(param) ? param[0] : param
  const styles = useThemedStyles(mobileOnboardingStylesSheet)
  const t = useMobileTranslation()
  const router = useRouter()
  const [busyChoice, setBusyChoice] = useState<MobileOnboardingBusyChoice>(null)
  const [error, setError] = useState<string | null>(null)
  const choiceInFlightRef = useRef(false)

  // Block Android hardware Back too; stack gesture settings alone cannot require every onboarding choice.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => true)
      return () => subscription.remove()
    }, [])
  )

  const continueToApp = useCallback(() => {
    router.replace(hostId ? `/h/${hostId}` : '/')
  }, [hostId, router])

  const chooseSessionView = useCallback(
    async (view: MobileSessionView) => {
      // Ref prevents rapid taps persisting conflicting choices before state disables buttons.
      if (choiceInFlightRef.current) {
        return
      }
      choiceInFlightRef.current = true
      setBusyChoice(view)
      setError(null)
      try {
        await saveDefaultSessionView(view)
        continueToApp()
      } catch {
        setError(
          t('app.mobileOnboarding.saveChoiceFailed', 'Your choice could not be saved. Try again.')
        )
        setBusyChoice(null)
        choiceInFlightRef.current = false
      }
    },
    [continueToApp, t]
  )

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.brandRow}>
        <OrcaLogo size={22} />
        <Text style={styles.brandName}>{APP_DISPLAY_NAME}</Text>
      </View>
      <MobileOnboardingPage
        busyChoice={busyChoice}
        error={error}
        onSessionChoice={(view) => void chooseSessionView(view)}
      />
    </SafeAreaView>
  )
}
