// These services depend on the iOS/Android app stores or Expo background jobs.
const none = () => {}
const empty = Object.freeze([])
export const useHomeSparePage = none
export const warmUpWebShell = none
export const OrcaReservedRegions = null
export const MobileHomeAppMoveBanner = () => null
export const MobileHomeAppUpdateCard = () => null
export const loadMobileOnboardingSteps = async () => empty
export const mobileOnboardingDestination = () => '/'
export const requestNotificationCatchup = async () => {}
export const dismissHostPushNotification = async () => {}
export const attachPushRegistration = () => none
export const unregisterPushForRemovedHost = async () => none
export const deleteHostPageCache = async () => {}
export const forgetHostUpdateFailures = async () => {}
