import type { ReactNode } from 'react'
import { Pressable } from 'react-native'
import { Copy, Folder, Laptop } from 'lucide-react-native'
import { ListRow } from '../components/list/ListGroup'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useClipboardWriter } from '../platform/clipboard/clipboard'
import { SettingsSection } from '../settings/settings-screen-frame'
import { feedback, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

export function MobileBotComputerPage(props: {
  hostName: string
  folderPath: string | null
  banner: ReactNode
  showToast: (message: string) => void
  onBack: { label: string; onPress: () => void }
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const { folderPath } = props
  const icon = (Icon: typeof Laptop) => <Icon size={18} color={colors.textSecondary} />
  return (
    <>
      <SheetHeader title={t('bots.settings.computer', 'Computer')} onBack={props.onBack} />
      {props.banner}
      <SettingsSection
        first
        footer={t(
          'bots.settings.computerFoot',
          'Its connectors, tools and files live on {{host}}.',
          {
            host: props.hostName
          }
        )}
      >
        <ListRow
          leading={icon(Laptop)}
          title={props.hostName}
          subtitle={t(
            'bots.settings.computerDetail',
            'Runs this bot’s chats, tools and automations'
          )}
        />
        {folderPath ? (
          <ListRow
            leading={icon(Folder)}
            title={t('bots.settings.folder', 'Folder')}
            subtitle={folderPath}
            accessory={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('bots.settings.copyPath', 'Copy path')}
                hitSlop={8}
                style={({ pressed }) => [styles.copy, pressed && styles.pressed]}
                onPress={() =>
                  void clipboard.writeText(folderPath).then(
                    () => props.showToast(t('bots.settings.pathCopied', 'Path copied')),
                    () => props.showToast(t('bots.settings.copyFailed', 'Couldn’t copy'))
                  )
                }
              >
                <Copy size={17} color={colors.textSecondary} />
              </Pressable>
            }
          />
        ) : null}
      </SettingsSection>
    </>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  copy: { padding: spacing.xs },
  pressed: { opacity: feedback.pressedOpacity }
}))
