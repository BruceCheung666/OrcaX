// Resolve shared code against the Harmony runtime, keeping a single React and RPC context.
const platformModules = {
  'expo-crypto': 'crypto.js',
  'expo-router': 'platform/navigation.jsx',
  'expo-network': 'platform/optional.js',
  'expo-clipboard': 'platform/services.js',
  'expo-constants': 'platform/services.js',
  'expo-localization': 'platform/services.js',
  '@react-native-async-storage/async-storage': 'platform/preferences.js',
  'react-native-safe-area-context': 'platform/safe-area.jsx',
  'react-native-svg': 'platform/svg.jsx',
  'react-native-gesture-handler': 'platform/gestures.jsx',
  'react-native-reanimated': 'platform/motion.jsx'
}
const replacements = {
  'device-store/device-store': 'platform/workspace-store.js',
  'transport/encryption/direct-e2ee-framing-policy': 'framing.js',
  'host-catalog/host-store': 'computers.js',
  'host-catalog/scrub-migrated-host-token': 'computers.js',
  'host-credentials/pairing-keychain': 'computers.js',
  'host-descriptors/host-descriptor-persistence': 'computers.js',
  'transport/connection/host-logical-client': 'platform/connection.js',
  'diagnostics/connection/connection-revival-triggers': 'platform/connection.js',
  'navigation/use-open-host-stack-route': 'platform/navigation.jsx',
  'components/host-connection/ProtocolBlockScreen': 'screens.jsx',
  'components/reorder/DragReorderList': 'platform/reorder.jsx',
  'platform/haptics/haptics': 'platform/services.js',
  'query/native-query-persistence': 'platform/services.js',
  'home/home-query-restore': 'platform/services.js'
}
const optional = [
  'account/sign-in-sheet',
  'notifications/push-registration/push-token',
  'notifications/foreground-delivery/android-foreground-push',
  'notifications/foreground-delivery/desktop-notification-channel',
  'notifications/dismissal/push-tray-dismissal',
  'account/computers/phone-computers',
  'artifacts/MobileArtifacts',
  'diagnostics/crash/mobile-crash-capture',
  'home/use-home-spare-page',
  'home/MobileHomeAppUpdateCard',
  'home/MobileHomeAppMoveBanner',
  'onboarding/mobile-onboarding-plan',
  'notifications/dismissal/push-socket-dismissal',
  'notifications/dismissal/push-dismissal-reconciliation',
  'notifications/push-registration',
  'mobile-web-shell/generations/removed-host-shell-cache',
  '../modules/orca-mobile-web-shell/src/index',
  '../modules/orca-reserved-regions/src'
]
module.exports = {
  entryPoint: 'app.jsx',
  platformModules,
  sourceModules: [
    ...Object.entries(replacements),
    ...optional.map((key) => [key, 'platform/optional.js'])
  ]
}
