import { useEffect, useSyncExternalStore } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { getNotificationNavigationTarget } from '../navigation/notification-routing'
import { useOpenNotificationRoute } from '../navigation/use-open-notification-route'
import { currentInAppAlert, dismissInAppAlerts, subscribeInAppAlerts } from './foreground-alerts'

export function InAppNotificationBanner() {
  const alert = useSyncExternalStore(subscribeInAppAlerts, currentInAppAlert, () => null)
  const insets = useSafeAreaInsets()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const open = useOpenNotificationRoute()

  useEffect(() => {
    if (!alert) {
      return
    }
    AccessibilityInfo.announceForAccessibility([alert.title, alert.body].filter(Boolean).join('. '))
    const timeout = setTimeout(() => dismissInAppAlerts((item) => item === alert), 6000)
    return () => clearTimeout(timeout)
  }, [alert])

  if (!alert) {
    return null
  }
  const dismiss = () => dismissInAppAlerts((item) => item === alert)
  const visit = () => {
    if (currentInAppAlert() !== alert) {
      return
    }
    dismiss()
    const target = getNotificationNavigationTarget(alert)
    if (target) {
      open(target)
    }
  }
  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: insets.top + spacing.sm }]}>
      <View style={styles.banner}>
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('common.open', 'Open')}
          onPress={visit}
          style={({ pressed }) => [styles.content, pressed && pressedStyle]}
        >
          {alert.title ? (
            <Text style={styles.title} numberOfLines={1}>
              {alert.title}
            </Text>
          ) : null}
          {alert.body ? (
            <Text style={styles.body} numberOfLines={3}>
              {alert.body}
            </Text>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('components.hostRouteNoticeBanner.dismissNotice', 'Dismiss notice')}
          onPress={dismiss}
          style={({ pressed }) => [styles.close, pressed && pressedStyle]}
        >
          <X size={16} color={colors.textSecondary} />
        </Pressable>
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  layer: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center'
  },
  banner: {
    width: '100%',
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    borderRadius: radii.surface
  },
  content: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingLeft: spacing.lg,
    paddingVertical: spacing.md,
    gap: spacing.xxs
  },
  title: { ...type.rowTitle, fontWeight: '600', color: colors.textPrimary },
  body: { ...type.rowSubtitle, color: colors.textSecondary },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }
}))
