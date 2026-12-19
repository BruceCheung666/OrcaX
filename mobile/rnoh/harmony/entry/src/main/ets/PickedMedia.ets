import { common } from '@kit.AbilityKit'
import { uniformTypeDescriptor } from '@kit.ArkData'
import { util } from '@kit.ArkTS'
import { fileIo as fs, fileUri, picker } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { pasteboard } from '@kit.BasicServicesKit'
import { ClipboardReader } from './Clipboard'

const base64 = new util.Base64Helper()

interface StagedCopy {
  path: string
  size: number
}

class PickedItem {
  uri: string
  name?: string
  mimeType?: string
  size?: number

  constructor(id: string) {
    this.uri = id
  }
}

function mimeForName(name: string): string {
  const dot = name.lastIndexOf('.')
  if (dot > 0) {
    try {
      const type = uniformTypeDescriptor.getUniformDataTypeByFilenameExtension(name.slice(dot).toLowerCase())
      const mime = uniformTypeDescriptor.getTypeDescriptor(type).mimeTypes[0]
      if (mime && /^[\w.+-]+\/[\w.+-]+$/.test(mime)) return mime
    } catch {}
  }
  return 'application/octet-stream'
}

async function select(context: common.UIAbilityContext, source: string, limit: number): Promise<string[]> {
  if (source === 'library') {
    const options = new photoAccessHelper.PhotoSelectOptions()
    options.MIMEType = photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE
    options.maxSelectNumber = limit
    return (await new photoAccessHelper.PhotoViewPicker().select(options)).photoUris
  }
  if (source !== 'files') throw new Error('Unknown media source')
  const options = new picker.DocumentSelectOptions()
  options.maxSelectNumber = limit
  return new picker.DocumentViewPicker(context).select(options)
}

// ArkWeb and the receiving agent may not decode HEIF. Keep document picks byte-for-byte.
async function stagePhoto(file: fs.File, path: string, item: PickedItem): Promise<void> {
  const source = image.createImageSource(file.fd)
  try {
    const info = await source.getImageInfo()
    item.mimeType = info.mimeType
    if (['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(info.mimeType)) {
      await fs.copyFile(file.fd, path)
      return
    }
    const output = await fs.open(path, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC)
    try {
      const packer = image.createImagePacker()
      try {
        await packer.packToFile(source, output.fd, { format: 'image/jpeg', quality: 95 })
        item.mimeType = 'image/jpeg'
        item.name = (item.name ?? 'photo').replace(/\.[^.]*$/, '') + '.jpg'
      } finally {
        await packer.release()
      }
    } finally {
      await fs.close(output)
    }
  } finally {
    await source.release()
  }
}

export class PickedMedia {
  private files: Map<string, StagedCopy> = new Map()
  private sequence: number = 0
  private picking: boolean = false
  private closed: boolean = false
  private context: common.UIAbilityContext
  readonly prefix: string

  constructor(context: common.UIAbilityContext, key: string) {
    this.context = context
    this.prefix = 'orca-media-' + key + '-'
  }

  async pick(source: string, limit: number, maxBytes: number): Promise<string> {
    if (this.closed || this.picking || limit < 1) throw new Error('Picker unavailable')
    this.picking = true
    try {
      if (source === 'clipboard') return await this.clipboard(maxBytes)
      const uris = await select(this.context, source, limit)
      if (uris.length > limit) throw new Error('Too many selected items')
      const items: PickedItem[] = []
      for (const uri of uris) {
        if (this.closed) break
        items.push(await this.stage(uri, source === 'library', maxBytes))
      }
      return JSON.stringify(items)
    } finally {
      this.picking = false
    }
  }

  private async clipboard(maxBytes: number): Promise<string> {
    const data = await ClipboardReader.takeImage()
    if (!data || this.closed) return '[]'
    if (!data.hasType(pasteboard.MIMETYPE_PIXELMAP)) {
      if (data.hasType(pasteboard.MIMETYPE_TEXT_URI)) {
        const uri = data.getPrimaryUri()
        if (/^file:\/\/(media|docs)\//.test(uri)) {
          return JSON.stringify([await this.stage(uri, true, maxBytes)])
        }
      }
      return '[]'
    }
    const pixels = data.getPrimaryPixelMap()
    if (!pixels) return '[]'
    const item = new PickedItem(String(++this.sequence))
    item.name = 'clipboard.png'
    item.mimeType = 'image/png'
    const path = this.context.cacheDir + '/' + this.prefix + item.uri
    const packer = image.createImagePacker()
    try {
      const output = await fs.open(path, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY | fs.OpenMode.TRUNC)
      try {
        await packer.packToFile(pixels, output.fd, { format: 'image/png', quality: 100 })
        item.size = (await fs.stat(output.fd)).size
      } finally {
        await fs.close(output)
      }
      if (!this.closed && item.size <= maxBytes) this.files.set(item.uri, { path, size: item.size })
      return JSON.stringify([item])
    } finally {
      if (!this.files.has(item.uri)) await fs.unlink(path).catch(() => {})
      await Promise.all([packer.release(), pixels.release()])
    }
  }

  private async stage(uri: string, photo: boolean, maxBytes: number): Promise<PickedItem> {
    // Only return an opaque id, never the provider URI or the local cache path.
    const item = new PickedItem(String(++this.sequence))
    const path = this.context.cacheDir + '/' + this.prefix + item.uri
    try {
      const file = await fs.open(uri, fs.OpenMode.READ_ONLY)
      try {
        const stat = await fs.stat(file.fd)
        if (!stat.isFile() || stat.size < 0) throw new Error('Invalid selection')
        if (stat.size > maxBytes) {
          item.size = stat.size
          return item
        }
        item.name = new fileUri.FileUri(uri).name
        if (photo) {
          await stagePhoto(file, path, item)
        } else {
          item.mimeType = mimeForName(item.name)
          await fs.copyFile(file.fd, path)
        }
        const size = (await fs.stat(path)).size
        if (!photo && size !== stat.size) throw new Error('File changed during selection')
        item.size = size
      } finally {
        await fs.close(file)
      }
      if (!this.closed && item.size <= maxBytes) this.files.set(item.uri, { path, size: item.size })
    } catch {
      // A missing size marks an unreadable item in a multi-selection.
      item.size = undefined
    } finally {
      if (!this.files.has(item.uri)) await fs.unlink(path).catch(() => {})
    }
    return item
  }

  async read(id: string, offset: number, length: number): Promise<string> {
    const copy = this.files.get(id)
    if (!copy) throw new Error('Unknown selection')
    if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) ||
      offset < 0 || length < 0 || offset + length > copy.size) throw new Error('Invalid media range')
    if (length === 0) return ''
    const file = await fs.open(copy.path, fs.OpenMode.READ_ONLY)
    try {
      const bytes = new ArrayBuffer(length)
      if (await fs.read(file.fd, bytes, { offset }) !== length) throw new Error('Short read')
      return base64.encodeToString(new Uint8Array(bytes))
    } finally {
      await fs.close(file)
    }
  }

  release(id: string): void {
    const copy = this.files.get(id)
    if (!copy) return
    this.files.delete(id)
    fs.unlink(copy.path).catch(() => {})
  }

  close(): void {
    this.closed = true
    this.files.forEach((_, id) => this.release(id))
  }
}
