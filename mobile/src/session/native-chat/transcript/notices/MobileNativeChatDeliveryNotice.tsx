import { Text, View } from 'react-native'
import { Clock } from 'lucide-react-native'
import type { NativeChatMessage } from '../../../../../../src/shared/native-chat/native-chat-types'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
export function MobileNativeChatMessageDelivery({ message }: { message: NativeChatMessage }) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  if (message.notAnswered && !message.from) {
    // A quiet word, never the red Not sent state: the agent has this message.
    return (
      <View style={styles.under}>
        <Text style={styles.text}>
          {message.notAnswered === 'stop'
            ? t('components.native-chat.steer.notAnsweredStop', 'Not answered before Stop')
            : t('components.native-chat.steer.notAnswered', 'Not answered')}
        </Text>
      </View>
    )
  }
  return message.unreadSteer ? (
    <View style={styles.under}>
      <View style={styles.pill}>
        <Clock size={13} color={colors.textMuted} />
        <Text style={styles.text}>
          {t('components.native-chat.steer.unread', 'Waiting to be read')}
        </Text>
      </View>
    </View>
  ) : null
}

const stylesSheet = themedStyleSheet((colors) => ({
  under: { marginTop: spacing.xs },
  pill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgRaised,
    borderRadius: 999,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2
  },
  text: { fontSize: typography.metaSize, color: colors.textSecondary }
}))
