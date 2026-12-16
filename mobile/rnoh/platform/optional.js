// These services depend on the iOS/Android app stores, Expo background jobs or Relay.
const none = () => {}
const empty = Object.freeze([])
export const useHomeSparePage = none
export const warmUpWebShell = none
export const OrcaReservedRegions = null
export const MobileHomeAppMoveBanner = () => null
export const MobileHomeAppUpdateCard = () => null
export const useSharedAgentRequests = () => empty
export const MobileSharedAgentRequestRows = () => null
export const useHomeSharedAgentRows = () => empty
export const loadMobileOnboardingSteps = async () => empty
export const mobileOnboardingDestination = () => '/'
export const subscribeToDesktopNotifications = () => none
export const attachPushRegistration = () => none
export const unregisterPushForRemovedHost = async () => none
// No persistent per-desktop document store or update history on Harmony.
export const wipeHostStore = async () => {}
export const deleteHostPageCache = async () => {}
export const forgetHostUpdateFailures = async () => {}
export const readMobileRelayCredentialBundle = async () => null
