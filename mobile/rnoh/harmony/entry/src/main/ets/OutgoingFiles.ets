import { common, wantConstant } from '@kit.AbilityKit'
import { uniformTypeDescriptor } from '@kit.ArkData'
import { util } from '@kit.ArkTS'
import { pasteboard } from '@kit.BasicServicesKit'
import { fileIo as fs, fileUri } from '@kit.CoreFileKit'
import { image } from '@kit.ImageKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { filePreview } from '@kit.PreviewKit'
import { rcp } from '@kit.RemoteCommunicationKit'
import { systemShare } from '@kit.ShareKit'

const base64 = new util.Base64Helper()
const extensions: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/bmp': 'bmp', 'image/x-icon': 'ico'
}

class Transfer {
  folder: string
  path: string
  limit: number
  size: number = 0
  busy: boolean = false
  download?: rcp.Session

  constructor(folder: string, name: string, limit: number) {
    this.folder = folder
    this.path = folder + '/' + name
    this.limit = limit
  }

  async append(bytes: ArrayBuffer): Promise<void> {
    if (this.size + bytes.byteLength > this.limit) throw new Error('Transfer too large')
    const file = await fs.open(this.path, fs.OpenMode.WRITE_ONLY | fs.OpenMode.APPEND)
    try {
      if (await fs.write(file.fd, bytes) !== bytes.byteLength) throw new Error('Short write')
      this.size += bytes.byteLength
    } finally {
      await fs.close(file)
    }
  }

  async fetch(url: string): Promise<void> {
    if (!/^https:\/\/[^\s\\/@?#]+(?:[/?#][^\s\\]*)?$/i.test(url) || url.length > 16384) {
      throw new Error('Invalid image URL')
    }
    const session = rcp.createSession({
      requestConfiguration: { transfer: { autoRedirect: false, timeout: { connectMs: 10000, transferMs: 30000 } } }
    })
    this.download = session
    try {
      const response = await session.get(url, (data: ArrayBuffer) => this.append(data))
      if (response.statusCode !== 200) throw new Error('Image download failed')
    } finally {
      this.download = undefined
      session.close()
    }
  }

  remove(): void {
    if (this.download) {
      try { this.download.cancel() } catch {}
    }
    fs.rmdir(this.folder).catch(() => {})
  }
}

async function share(context: common.UIAbilityContext, path: string): Promise<void> {
  const ext = path.substring(path.lastIndexOf('/') + 1).match(/\.[a-zA-Z0-9]+$/)
  const type = ext ? uniformTypeDescriptor.getUniformDataTypeByFilenameExtension(ext[0].toLowerCase()) : ''
  const data = new systemShare.SharedData({
    utd: type || uniformTypeDescriptor.UniformDataType.FILE,
    uri: fileUri.getUriFromPath(path)
  })
  await new systemShare.ShareController(data).show(context, {})
}

async function save(context: common.UIAbilityContext, path: string, extension: string): Promise<void> {
  const helper = photoAccessHelper.getPhotoAccessHelper(context)
  const uris = await helper.showAssetsCreationDialog([fileUri.getUriFromPath(path)], [{
    title: 'orcax-' + Date.now(),
    fileNameExtension: extension,
    photoType: photoAccessHelper.PhotoType.IMAGE
  }])
  if (!uris[0]) throw new Error('Save cancelled')
  const dest = await fs.open(uris[0], fs.OpenMode.WRITE_ONLY)
  try {
    await fs.copyFile(path, dest.fd)
  } finally {
    await fs.close(dest)
  }
}

// The page supplies no local paths. A validated basename lives in its own private directory.
export class OutgoingFiles {
  readonly prefix: string
  private context: common.UIAbilityContext
  private generation: number = 0
  private active: Map<number, Transfer> = new Map()
  private presented: Map<string, Transfer> = new Map()

  constructor(context: common.UIAbilityContext, key: string) {
    this.context = context
    this.prefix = 'orca-out-' + key + '-'
  }

  async begin(id: number, name: string, limit: number): Promise<void> {
    if (!Number.isSafeInteger(id) || this.active.has(id) || !name || name === '.' || name === '..' ||
      /[\/\\\u0000-\u001f\u007f]/.test(name) || !Number.isSafeInteger(limit) || limit < 1) {
      throw new Error('Invalid transfer')
    }
    const file = new Transfer(this.context.cacheDir + '/' + this.prefix + id, name, limit)
    this.active.set(id, file)
    await fs.mkdir(file.folder)
    if (!this.active.has(id)) {
      file.remove()
      throw new Error('Cancelled transfer')
    }
    await fs.close(await fs.open(file.path, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY))
  }

  async write(id: number, offset: number, data: string): Promise<void> {
    const file = this.active.get(id)
    if (!file || file.busy || offset !== file.size) throw new Error('Invalid transfer offset')
    file.busy = true
    try {
      const bytes = await base64.decode(data)
      await file.append(bytes.buffer as ArrayBuffer)
    } finally {
      file.busy = false
    }
  }

  private check(id: number): void {
    if (!this.active.has(id)) throw new Error('Cancelled transfer')
  }

  private async prepareImage(id: number, file: Transfer, copy: boolean): Promise<string> {
    const handle = await fs.open(file.path, fs.OpenMode.READ_ONLY)
    try {
      const source = image.createImageSource(handle.fd)
      try {
        const info = await source.getImageInfo()
        const ext = extensions[info.mimeType]
        if (!ext || info.size.width * info.size.height > 32 * 1024 * 1024) throw new Error('Unsupported image')
        if (copy) {
          const pixels = await source.createPixelMap()
          try {
            this.check(id)
            await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, pixels))
          } finally {
            await pixels.release()
          }
        } else {
          const path = file.folder + '/image.' + ext
          await fs.rename(file.path, path)
          file.path = path
        }
        return ext
      } finally {
        await source.release()
      }
    } finally {
      await fs.close(handle)
    }
  }

  private async view(id: number, file: Transfer, mime: string): Promise<boolean> {
    const uri = fileUri.getUriFromPath(file.path)
    const supported = await filePreview.canPreview(this.context, uri).catch(() => false)
    this.check(id)
    const generation = this.generation
    this.retain(id, 'view', file)
    if (supported) {
      try {
        await filePreview.openPreview(this.context, {
          uri, title: file.path.substring(file.path.lastIndexOf('/') + 1), mimeType: mime
        })
        return true
      } catch {
        // A viewer from another app can still handle a type missing from the system preview.
      }
    }
    if (this.presented.get('view') !== file || this.generation !== generation) return false
    try {
      await this.context.startAbility({
        action: 'ohos.want.action.viewData', uri, type: mime,
        flags: wantConstant.Flags.FLAG_AUTH_READ_URI_PERMISSION
      })
      return true
    } catch {
      return false
    }
  }

  // Handing off can background Orca before the promise resolves. Keep one URI per action.
  private retain(id: number, action: string, file: Transfer): void {
    this.active.delete(id)
    this.presented.get(action)?.remove()
    this.presented.set(action, file)
  }

  async present(id: number, action: string, detail: string): Promise<boolean> {
    const file = this.active.get(id)
    if (!file || file.busy) throw new Error('No staged file')
    file.busy = true
    if (action === 'view') return this.view(id, file, detail)
    if (action !== 'fileShare') {
      if (detail) await file.fetch(detail)
      this.check(id)
      const ext = await this.prepareImage(id, file, action === 'copy')
      this.check(id)
      if (action === 'copy') return true
      if (action === 'save') {
        this.active.delete(id)
        try {
          await save(this.context, file.path, ext)
          return true
        } finally {
          file.remove()
        }
      }
      if (action !== 'share') throw new Error('Unsupported image action')
    }
    this.retain(id, action, file)
    await share(this.context, file.path)
    return true
  }

  discard(id: number): void {
    this.active.get(id)?.remove()
    this.active.delete(id)
  }

  suspend(): void {
    this.generation++
    this.active.forEach((file: Transfer) => file.remove())
    this.active.clear()
  }
}
