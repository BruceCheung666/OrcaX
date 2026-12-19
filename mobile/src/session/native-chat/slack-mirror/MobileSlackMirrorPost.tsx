// Under the owner's Orca-typed message on the phone: its Slack post's Posting or failed line.
import { Text, View } from 'react-native'
import { CircleAlert } from 'lucide-react-native'
import { MobileConnectorSourceIcon } from '../../../bots/MobileConnectorSourceIcon'
import { spacing, typography } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'
import { useMobileColors } from '../../../theme/use-mobile-color-scheme'
import { slackMirrorPostLine } from '../../../../../src/shared/connectors/slack-mirror-post-line'
import { useMobileSlackMirrorContext } from './use-mobile-slack-mirror'
import { useMobileSlackMirrorCopy } from './mobile-slack-mirror-copy'

export function MobileSlackMirrorPostLine({
  messageId
}: {
  messageId: string
}): React.JSX.Element | null {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const say = useMobileSlackMirrorCopy()
  const mirror = useMobileSlackMirrorContext()
  const line = slackMirrorPostLine(mirror?.mirrorPosts?.[messageId])
  if (!line) {
    return null
  }
  if (line.kind === 'posting') {
    return (
      <View style={styles.line}>
        <MobileConnectorSourceIcon source="slack" size={12} />
        <Text style={styles.meta}>{say(line.copy)}</Text>
      </View>
    )
  }
  return (
    <View style={styles.line}>
      <CircleAlert size={12} color={colors.statusRed} />
      <Text style={styles.failed}>{say(line.copy)}</Text>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  meta: { fontSize: typography.metaSize, color: colors.textMuted },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.xxs
  },
  failed: { fontSize: typography.metaSize, color: colors.statusRed }
}))
