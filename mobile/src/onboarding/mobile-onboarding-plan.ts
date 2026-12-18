import { shouldPresentSessionViewOptIn } from '../session/session-view-opt-in-gate'

export const MOBILE_ONBOARDING_STEPS = ['session-view'] as const
export type MobileOnboardingStep = (typeof MOBILE_ONBOARDING_STEPS)[number]
export type MobileOnboardingDestination =
  | '/'
  | `/h/${string}`
  | {
      pathname: '/mobile-onboarding'
      params: { steps: string; hostId?: string }
    }

export async function loadMobileOnboardingSteps(): Promise<MobileOnboardingStep[]> {
  return (await shouldPresentSessionViewOptIn()) ? ['session-view'] : []
}

export function mobileOnboardingDestination(
  steps: readonly MobileOnboardingStep[],
  hostId?: string
): MobileOnboardingDestination {
  if (steps.length === 0) {
    return hostId ? `/h/${hostId}` : '/'
  }
  return {
    pathname: '/mobile-onboarding',
    params: { steps: steps.join(','), ...(hostId ? { hostId } : {}) }
  }
}
