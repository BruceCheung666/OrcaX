// These services depend on the iOS/Android app stores or Expo native modules.
const none = () => {}
const empty = Object.freeze([])
export const recordNativeScreenCrash = none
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

export const MobileArtifacts = () => null
export const NetworkStateType = { NONE: 'NONE' }
export const getNetworkStateAsync = async () => ({ type: NetworkStateType.NONE })
export const getIpAddressAsync = async () => null

const off = Object.freeze({ list: null, problem: 'off' })
export const phoneComputers = {
  getState: () => off,
  subscribe: () => none,
  refresh: async () => {},
  open: async () => ({ status: 'failed' }),
  start: () => none
}

export const openAuthSessionAsync = async () => ({ type: 'cancel' })
// Foreground banners run on the live connection. No background push token is registered.
export const getHostPushSupported = () => false
export const getHostPushSupportCompletion = () => null
export const getDevicePushToken = async () => null
export const addPushTokenListener = () => none
export const DESKTOP_NOTIFICATION_CHANNEL_ID = ''
export const ensureDesktopNotificationChannel = async () => {}
export const presentForegroundPush = async () => {}
export const dismissRememberedPushNotifications = none
export const dismissPresentedPushNotification = async () => {}
