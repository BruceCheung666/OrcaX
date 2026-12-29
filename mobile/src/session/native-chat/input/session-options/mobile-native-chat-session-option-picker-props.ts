import type { MobileStructuredHarnessSwitch } from '../../agent-session/mobile-structured-agent-session-contract'
import type {
  MobileHarnessSwitchPickerContext,
  MobileHarnessSwitchPickerData
} from './use-mobile-harness-switch-picker'
import type { MobileNativeChatSessionOptionsController } from './use-mobile-native-chat-session-options'
import type { MobileNativeChatContext } from '../../composer/commands/MobileNativeChatContextUsage'

export type MobileNativeChatPickerPresentation = { page: string | null; refocus: boolean }
export type MobileNativeChatSessionOptionPickersProps = {
  controller: MobileNativeChatSessionOptionsController
  scopeKey?: string | null
  // Mid-turn terminal model commands would interleave with agent output.
  isWorking: boolean
  // Block applies during composer send: the host’s body/Enter delay could submit the setting as prompt text.
  sendInFlight?: boolean
  harnessSwitch?: MobileStructuredHarnessSwitch | null
  harnessSwitchContext?: MobileHarnessSwitchPickerContext | null
  harnessSwitchPicker?: MobileHarnessSwitchPickerData | null
}

export type PresentationProps = {
  /** The sheet's title: the agent's name. */
  title?: string
  context?: MobileNativeChatContext
  presentation: MobileNativeChatPickerPresentation | null
  onNavigate: (page: string | null) => void
  onDrawerOpen: (page: string) => void
  onDrawerAfterClose?: () => void
}
