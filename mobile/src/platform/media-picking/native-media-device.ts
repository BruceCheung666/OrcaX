import * as Clipboard from 'expo-clipboard'
import * as DocumentPicker from 'expo-document-picker'
import { Directory, File as FsFile, FileMode, Paths } from 'expo-file-system'
import * as ImagePicker from 'expo-image-picker'
import { agentReadableLibraryImageOptions } from '../../files/attachments/mobile-image-source-picker'
import type { MediaHandleRegistry } from '../../mobile-web-shell/native-capabilities/media-handle-registry'
import { BRIDGE_MEDIA_READ_MAX_BYTES } from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import { MobileImageBase64Accumulator } from '../../files/attachments/mobile-image-base64-accumulator'
import type { NativeMediaDeps } from './native-media'

const DATA_URL_PREFIX_RE = /^data:image\/[a-z0-9.+-]+;base64,/i

// Isolate native imports so handlers can be tested with injected device calls.
// Android may return an uncopied content: URI; copy it into cache before minting a handle whose release deletes the file.
export function ownsStagedMediaUri(uri: string): boolean {
  return uri.startsWith('file:')
}

function stagedMediaFile(extension: string): FsFile {
  return new FsFile(Paths.cache, `orca-media-${Date.now()}-${Math.random()}.${extension}`)
}

// Another app may still read the last file handed to it, so a folder's earlier contents are cleared only when the next one starts.
// Each start gets its own subfolder so an aborted run's cleanup cannot delete its replacement.
export function freshCacheFolder(name: string): Directory {
  const root = new Directory(Paths.cache, name)
  if (root.exists) {
    root.delete()
  }
  const folder = new Directory(root, `${Date.now()}-${Math.random().toString(36).slice(2)}`)
  folder.create({ intermediates: true })
  return folder
}

export function discardUnreturnedMediaFile(file: FsFile): void {
  try {
    file.delete()
  } catch {
    // Best effort; the cache is the OS's to reclaim.
  }
}

// Weigh before calling: on expo-file-system 58.0.13, File.copy() can produce empty files for piped content: URIs (#53385).
export async function copyPickedMediaIntoCache(uri: string): Promise<string> {
  const destination = stagedMediaFile('bin')
  destination.create({ overwrite: true })
  try {
    await destination.write(await new FsFile(uri).bytes())
  } catch (error) {
    // Remove the failed destination because callers never receive its URI.
    discardUnreturnedMediaFile(destination)
    throw error
  }
  return destination.uri
}

export function discardStagedMedia(uri: string): void {
  new FsFile(uri).delete()
}

// Decode chunks before joining; concatenating independently padded base64 corrupts the file.
async function readBase64(uri: string, start: number, end: number): Promise<string> {
  const handle = new FsFile(uri).open(FileMode.ReadOnly)
  try {
    handle.offset = start
    const accumulator = new MobileImageBase64Accumulator()
    let read = start
    while (read < end) {
      const bytes = await handle.readBytes(Math.min(BRIDGE_MEDIA_READ_MAX_BYTES, end - read))
      if (bytes.byteLength === 0) {
        break
      }
      read += bytes.byteLength
      accumulator.append(bytes)
    }
    return accumulator.finish()
  } finally {
    handle.close()
  }
}

export function nativeMediaDeviceDeps(
  registry: MediaHandleRegistry,
  reportsSkipped: () => boolean
): NativeMediaDeps {
  return {
    registry,
    // Use remaining capacity, never zero (unlimited), to bound copies before registry admission.
    launchLibrary: ({ multiple, limit }) =>
      ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        base64: false,
        allowsMultipleSelection: multiple,
        ...(multiple ? { selectionLimit: limit, orderedSelection: true } : {}),
        ...agentReadableLibraryImageOptions()
      }),
    // DocumentPicker has no selection cap; enforce remaining room again before staging and minting.
    launchFiles: ({ multiple }) =>
      DocumentPicker.getDocumentAsync({ type: '*/*', multiple, copyToCacheDirectory: true }),
    pickClipboard: async (isCurrent) => {
      const image = await Clipboard.getImageAsync({ format: 'png' })
      if (!image || !isCurrent()) {
        return null
      }
      const base64 = image.data.replace(DATA_URL_PREFIX_RE, '')
      const file = stagedMediaFile('png')
      file.create({ overwrite: true })
      try {
        await file.write(base64, { encoding: 'base64' })
      } catch (error) {
        discardUnreturnedMediaFile(file)
        throw error
      }
      return { uri: file.uri, mimeType: 'image/png', ...image.size }
    },
    fileSize: (uri) => new FsFile(uri).size,
    readBase64,
    ownsStagedUri: ownsStagedMediaUri,
    copyIntoCache: copyPickedMediaIntoCache,
    discard: discardStagedMedia,
    reportsSkipped
  }
}
