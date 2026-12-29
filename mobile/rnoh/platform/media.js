import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../src/shared/clipboard/clipboard-image'
import { MediaHandleRegistry } from '../../src/mobile-web-shell/native-capabilities/media-handle-registry'
import { createNativeMediaVerbServer } from '../../src/platform/media-picking/native-media'

export const mediaGrants = [
  'native.media.pick',
  'native.media.read',
  'native.media.release',
  'native.media.name',
  'native.media.skipped'
]

export function createHarmonyMedia(shell, key, reportsSkipped) {
  const sizes = new Map()
  function discard(uri) {
    sizes.delete(uri)
    shell.releaseMedia(key, uri)
  }
  const registry = new MediaHandleRegistry({ now: Date.now, discard })

  async function pick(source, { multiple, limit }) {
    const result = await shell.pickMedia(
      key,
      source,
      multiple ? limit : 1,
      CLIPBOARD_IMAGE_MAX_SOURCE_BYTES
    )
    const assets = JSON.parse(result)
    for (const { uri, size } of assets) {
      sizes.set(uri, size)
    }
    return { canceled: assets.length === 0, assets }
  }

  const serve = createNativeMediaVerbServer({
    registry,
    launchLibrary: (options) => pick('library', options),
    launchFiles: (options) => pick('files', options),
    pickClipboard: async (isCurrent) => {
      if (!isCurrent()) {
        return null
      }
      const { assets } = await pick('clipboard', { multiple: false })
      return assets[0] ?? null
    },
    ownsStagedUri: (uri) => sizes.has(uri),
    fileSize(uri) {
      const size = sizes.get(uri)
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new Error('Could not read the selected file')
      }
      return size
    },
    readBase64: (uri, start, end) => shell.readMedia(key, uri, start, end - start),
    discard,
    reportsSkipped: () => reportsSkipped
  })
  return { serve, dispose: () => registry.releaseAll() }
}
