const fs = require('node:fs')
const path = require('node:path')
const metro = require('metro')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const { createHarmonyMetroConfig } = require('@react-native-oh/react-native-harmony/metro.config')
const { build } = require('esbuild')
const {
  ensureCompressedLocaleCatalogsSync
} = require('../scripts/sync-compressed-locale-catalogs.cjs')
const out = 'harmony/entry/src/main/resources/rawfile'
fs.mkdirSync(out, { recursive: true })
fs.mkdirSync('harmony/AppScope/resources/base/media', { recursive: true })
fs.copyFileSync('../assets/icon.png', 'harmony/AppScope/resources/base/media/app_icon.png')

// Resolve shared code against the Harmony runtime, keeping a single React and RPC context.
const platformModules = {
  'expo-crypto': 'crypto.js',
  'expo-router': 'platform/navigation.jsx',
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
  'platform/haptics/haptics': 'platform/services.js',
  'query/native-query-persistence': 'platform/services.js',
  'home/home-query-restore': 'platform/services.js'
}
const optional = [
  'home/use-home-spare-page',
  'home/MobileHomeAppUpdateCard',
  'home/MobileHomeAppMoveBanner',
  'home/bots/MobileSharedAgentRequestRows',
  'home/bots/use-home-shared-agent-rows',
  'onboarding/mobile-onboarding-plan',
  'host-credentials/mobile-relay-credential-bundle',
  'notifications/mobile-notifications',
  'notifications/push-registration',
  'mobile-web-shell/generations/removed-host-shell-cache',
  '../modules/orca-mobile-web-shell/src/index',
  '../modules/orca-reserved-regions/src'
]
const overrides = new Map(
  [...Object.entries(replacements), ...optional.map((key) => [key, 'platform/optional.js'])].map(
    ([key, value]) => [path.resolve('../src', key), path.resolve(value)]
  )
)

async function bundle() {
  ensureCompressedLocaleCatalogsSync()
  await build({
    plugins: [
      {
        name: 'harmony-host',
        setup(builder) {
          // Lucide's barrel also re-exports a missing LucideProvider. Keep icon aliases only.
          builder.onLoad({ filter: /[/\\]lucide-react-native\.mjs$/ }, ({ path: file }) => ({
            contents: fs
              .readFileSync(file, 'utf8')
              .split('\n')
              .filter((line) => line.includes(" from './icons/"))
              .join('\n')
          }))
          builder.onResolve({ filter: /^\./ }, ({ resolveDir, path: specifier }) => {
            const original = path.resolve(resolveDir, specifier)
            // Agent search imports quick-open helpers. Drop their unused directory sorter on Hermes.
            if (original === path.resolve('../../src/shared/file-listing/file-name-sort')) {
              return { path: original + '.ts', sideEffects: false }
            }
            const file = overrides.get(original)
            if (file) {
              return { path: file }
            }
          })
          builder.onLoad({ filter: /\.(png|webp)$/ }, ({ path: image }) => {
            const uri =
              'data:image/' +
              path.extname(image).slice(1) +
              ';base64,' +
              fs.readFileSync(image, 'base64')
            return { contents: 'module.exports = ' + JSON.stringify({ uri }) }
          })
        }
      }
    ],
    entryPoints: ['app.jsx'],
    outfile: 'generated/app.js',
    bundle: true,
    platform: 'browser',
    format: 'cjs',
    target: 'es2020',
    jsx: 'automatic',
    external: ['react', 'react-native'],
    alias: Object.fromEntries(
      Object.entries(platformModules).map(([key, file]) => [key, path.resolve(file)])
    ),
    define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' }
  })
  const config = mergeConfig(
    getDefaultConfig(__dirname),
    createHarmonyMetroConfig({
      reactNativeHarmonyPackageName: '@react-native-oh/react-native-harmony'
    }),
    {
      maxWorkers: 2,
      watchFolders: [__dirname],
      resolver: { blockList: /[/\\]harmony[/\\](?:oh_modules|entry|build|\.hvigor)[/\\]/ }
    }
  )
  await metro.runBuild(config, {
    entry: 'index.jsx',
    platform: 'harmony',
    dev: false,
    minify: true,
    out: out + '/index.bundle.js'
  })
}
bundle().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
