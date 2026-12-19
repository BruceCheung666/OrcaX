import type { BrowserExtensionsBannerAssignment } from '../browser/extensions/browser-extensions-banner'

export const TELEMETRY_INSTALL_ID_MAX_LENGTH = 64

export function isTelemetryInstallId(value: unknown): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= TELEMETRY_INSTALL_ID_MAX_LENGTH
  )
}

export type OnboardingAgentSurfaceCohort = 'control' | 'treatment'

export function parseOnboardingAgentSurfaceCohort(
  value: unknown
): OnboardingAgentSurfaceCohort | undefined {
  return value === 'control' || value === 'treatment' ? value : undefined
}

export type ChatUiLaunchTipTargeting =
  | { mode: 'all' }
  | { mode: 'eligible-harnesses'; eligible: boolean }
  | { mode: 'not-switched'; eligible: boolean }

export type ChatUiLaunchTipCohort =
  | 'control'
  | 'treatment'
  | 'treatment-live-switch'
  | 'treatment-swapped-buttons'
  | 'treatment-center'

export type TelemetrySettings = {
  /** Retained for old profiles. New writes always use false. */
  optedIn: boolean | null
  /** Stable local assignment for feature availability and onboarding. */
  installId: string
  existedBeforeTelemetryRelease: boolean
  /** Frozen 50/50 assignment for fresh installs; absent for profiles predating the experiment. */
  onboardingLanguageCohort?: 'control' | 'treatment'
  /** Frozen on the first interactive desktop launch of a fresh install. */
  onboardingAgentSurfaceCohort?: OnboardingAgentSurfaceCohort
  /** Historical 70% control / 30% assignment; never changed by delivery expansions. */
  chatUiLaunchTipCohort?: ChatUiLaunchTipCohort
  /** Frozen corner-card-v3 assignment: 3/7 treatment for old controls, 60% for new enrollees. */
  chatUiLaunchTipRolloutCohort?: 'control' | 'treatment'
  /** Treatment cards split equally by eligibility; frozen locally from settings, never usage history. */
  chatUiLaunchTipButtonEmphasis?: 'normal' | 'swapped'
  chatUiLaunchTipTargeting?: ChatUiLaunchTipTargeting
  /** Written by main only; picks the browser extensions banner this install follows. */
  browserExtensionsBanner?: BrowserExtensionsBannerAssignment
}
