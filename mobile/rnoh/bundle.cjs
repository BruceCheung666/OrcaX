const fs = require('node:fs')
const path = require('node:path')
const metro = require('metro')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const { createHarmonyMetroConfig } = require('@react-native-oh/react-native-harmony/metro.config')
const { build } = require('esbuild')
const { entryPoint, platformModules, sourceModules } = require('./module-aliases.cjs')
const {
  ensureCompressedLocaleCatalogsSync
} = require('../scripts/sync-compressed-locale-catalogs.cjs')
const out = 'harmony/entry/src/main/resources/rawfile'
fs.mkdirSync(out, { recursive: true })
fs.mkdirSync('harmony/AppScope/resources/base/media', { recursive: true })
fs.copyFileSync('../assets/icon.png', 'harmony/AppScope/resources/base/media/app_icon.png')

const overrides = new Map(
  sourceModules.map(([key, file]) => [path.resolve('../src', key), path.resolve(file)])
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
    entryPoints: [entryPoint],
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
