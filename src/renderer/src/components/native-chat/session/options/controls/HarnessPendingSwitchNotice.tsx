import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { harnessSwitchHint } from './native-chat-harness-switcher-options'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { useNativeChatCodexProviderNames } from '../../../native-chat-codex-provider-names'

/** The switcher's footer while another agent is picked for the next message, with its Cancel. */
export function HarnessPendingSwitchNotice({
  harnessSwitch,
  onNotePick
}: {
  harnessSwitch: NativeChatHarnessSwitchControl
  onNotePick: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const providerNames = useNativeChatCodexProviderNames()
  const { pendingSwitch } = harnessSwitch
  if (!pendingSwitch || harnessSwitch.hidePendingSwitchNotice) {
    return null
  }
  return (
    <div
      role="status"
      className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-2.5 py-1.5 text-xs text-muted-foreground"
    >
      <span>{harnessSwitchHint(harnessSwitch, providerNames, t)}</span>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={harnessSwitch.switching}
        onClick={() => {
          onNotePick()
          if (harnessSwitch.activeCodexProviderId) {
            void harnessSwitch.switchTo(
              harnessSwitch.activeAgent,
              undefined,
              undefined,
              undefined,
              harnessSwitch.activeCodexProviderId
            )
          } else {
            void harnessSwitch.switchTo(harnessSwitch.activeAgent)
          }
        }}
      >
        {t('common.cancel', 'Cancel')}
      </Button>
    </div>
  )
}
