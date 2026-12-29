import type { CodexProvidersSettings } from '../../../../../../src/shared/agent-accounts/codex/codex-providers'
import { Pressable, Text, View } from 'react-native'
import { mobileTuiAgentLabel } from '../../../../agents/mobile-tui-agents'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { pressedStyle, spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import type { MobileStructuredHarnessSwitch } from '../../agent-session/mobile-structured-agent-session-contract'
import { LIST_ROW_PADDING } from '../../../../components/list/ListGroup'
import { SessionOptionCaption } from './MobileNativeChatSessionOptionRows'

export function FooterAction(props: {
  message: string
  actionLabel: string
  disabled?: boolean
  onAction: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={styles.footerRow}>
      <Text style={styles.footerText}>{props.message}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.actionLabel}
        accessibilityState={{ disabled: props.disabled }}
        disabled={props.disabled}
        hitSlop={8}
        onPress={props.onAction}
        style={({ pressed }) => [pressed && !props.disabled && styles.pressed]}
      >
        <Text style={[styles.footerBtn, props.disabled && styles.disabled]}>
          {props.actionLabel}
        </Text>
      </Pressable>
    </View>
  )
}

export function MobileNativeChatHarnessSwitchFooter({
  harnessSwitch,
  providerSettings
}: {
  providerSettings?: CodexProvidersSettings
  harnessSwitch: MobileStructuredHarnessSwitch | null
}): React.JSX.Element | null {
  const t = useMobileTranslation()
  if (harnessSwitch?.pendingSwitch) {
    return (
      <FooterAction
        message={t(
          'chat.harnessSwitch.pendingNextTurn',
          'Switches to {{agent}} for your next message',
          {
            agent: mobileTuiAgentLabel(
              harnessSwitch.pendingSwitch.agent,
              harnessSwitch.pendingSwitch.codexProviderId,
              providerSettings
            )
          }
        )}
        actionLabel={t('common.cancel', 'Cancel')}
        disabled={harnessSwitch.switching || harnessSwitch.unavailableReason === 'host-unreachable'}
        onAction={() => void harnessSwitch.cancelSwitch()}
      />
    )
  }
  if (harnessSwitch?.queuedSwitchAgent) {
    return (
      <SessionOptionCaption>
        {t('chat.harnessSwitch.queuedMessageSwitchesTo', 'Queued message switches to {{agent}}', {
          agent: mobileTuiAgentLabel(
            harnessSwitch.queuedSwitchAgent,
            harnessSwitch.queuedCodexProviderId,
            providerSettings
          )
        })}
      </SessionOptionCaption>
    )
  }
  return null
}

const stylesSheet = themedStyleSheet((colors) => ({
  pressed: pressedStyle,
  disabled: { color: colors.textMuted },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: LIST_ROW_PADDING,
    paddingTop: spacing.sm
  },
  footerText: { flex: 1, color: colors.textMuted, fontSize: typography.metaSize },
  footerBtn: { color: colors.textSecondary, fontSize: typography.metaSize, fontWeight: '500' }
}))
