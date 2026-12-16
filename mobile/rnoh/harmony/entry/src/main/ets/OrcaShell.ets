import { credential } from './PairedComputers'
import { UITurboModule } from '@rnoh/react-native-openharmony'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { util } from '@kit.ArkTS'
import { fileIo as fs } from '@kit.CoreFileKit'
import { deviceInfo, pasteboard } from '@kit.BasicServicesKit'
import { scanBarcode, scanCore } from '@kit.ScanKit'
import { promptAction } from '@kit.ArkUI'
import { preferences } from '@kit.ArkData'
import { i18n } from '@kit.LocalizationKit'
import { image } from '@kit.ImageKit'

const base64 = new util.Base64Helper()

export class DocumentSession {
  key: string
  paths: Map<string, string>
  shell: OrcaShell

  constructor(key: string, paths: Map<string, string>, shell: OrcaShell) {
    this.key = key
    this.paths = paths
    this.shell = shell
  }
  deliver: (json: string) => void = () => {}
}

export class OrcaShell extends UITurboModule {
  static active?: OrcaShell
  private document?: DocumentSession

  private path(hash: string): string {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid asset')
    return this.ctx.uiAbilityContext.cacheDir + '/orca-' + hash
  }

  random(size: number): string {
    const bytes = cryptoFramework.createRandom().generateRandomSync(size).data
    return base64.encodeToStringSync(bytes)
  }

  async cached(hash: string, size: number): Promise<boolean> {
    try {
      const path = this.path(hash)
      if ((await fs.stat(path)).size !== size) return false
      const file = await fs.open(path, fs.OpenMode.READ_ONLY)
      try {
        const buffer = new ArrayBuffer(size)
        if (await fs.read(file.fd, buffer) !== size) return false
        const digest = cryptoFramework.createMd('SHA256')
        await digest.update({ data: new Uint8Array(buffer) })
        const actual = (await digest.digest()).data
        for (let i = 0; i < actual.length; i++) {
          if (actual[i] !== parseInt(hash.substring(i * 2, i * 2 + 2), 16)) return false
        }
        return actual.length === 32
      } finally {
        await fs.close(file)
      }
    } catch {
      return false
    }
  }

  async write(hash: string, offset: number, encoded: string, last: boolean): Promise<void> {
    const path = this.path(hash)
    const tmp = path + '.part'
    const bytes = encoded.length ? base64.decodeSync(encoded) : new Uint8Array(0)
    const file = await fs.open(tmp, fs.OpenMode.CREATE | fs.OpenMode.WRITE_ONLY |
      (offset === 0 ? fs.OpenMode.TRUNC : fs.OpenMode.APPEND))
    try {
      if ((await fs.stat(file.fd)).size !== offset) throw new Error('Unexpected asset offset')
      if (encoded.length > 0) {
        if (await fs.write(file.fd, bytes.buffer) !== bytes.byteLength) throw new Error('Short write')
      }
    } finally {
      await fs.close(file)
    }
    if (last) {
      await fs.rename(tmp, path)
      if (!await this.cached(hash, offset + bytes.length)) {
        throw new Error('Asset verification failed')
      }
    }
  }

  open(key: string, manifest: string): void {
    const files = JSON.parse(manifest) as Record<string, string>
    const paths = new Map<string, string>()
    for (const name of Object.keys(files)) paths.set(name, this.path(files[name]))
    OrcaShell.active = this
    this.document = new DocumentSession(key, paths, this)
    AppStorage.setOrCreate('orcaDocument', key)
    this.prune(this.document).catch(() => {})
  }

  private async prune(document: DocumentSession): Promise<void> {
    const directory = this.ctx.uiAbilityContext.cacheDir
    const keep = new Set<string>()
    document.paths.forEach(path => { keep.add(path) })
    for (const name of await fs.listFile(directory)) {
      if (this.document !== document) return
      const path = directory + '/' + name
      if (/^orca-[a-f0-9]{64}(\.part)?$/.test(name) && !keep.has(path)) {
        await fs.unlink(path)
      }
    }
  }

  current(key: string): DocumentSession | undefined {
    return this.document?.key === key ? this.document : undefined
  }

  painted(key: string): void {
    if (this.current(key)) AppStorage.setOrCreate('orcaPaintedDocument', key)
  }

  close(key: string): void {
    if (!this.current(key)) return
    this.document = undefined
    OrcaShell.active = undefined
    AppStorage.setOrCreate('orcaDocument', '')
    AppStorage.setOrCreate('orcaPaintedDocument', '')
  }

  post(key: string, json: string): void {
    this.current(key)?.deliver(json)
  }

  emit(key: string, type: string, json: string = ''): void {
    if (this.current(key)) this.ctx.rnInstance.emitDeviceEvent('orcaShell', { key, type, json })
  }

  pairing(slot: number, operation: string, value: string): Promise<string> {
    return credential(slot, operation, value)
  }

  async scan(): Promise<string> {
    const result = await scanBarcode.startScanForResult(this.ctx.uiAbilityContext, {
      scanTypes: [scanCore.ScanType.QR_CODE], enableAlbum: false
    })
    return result.originalValue
  }

  async copy(value: string): Promise<void> {
    await pasteboard.getSystemPasteboard().setData(pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, value))
  }

  async paste(): Promise<string> {
    return (await pasteboard.getSystemPasteboard().getData()).getPrimaryText()
  }

  timeZone(): string {
    return i18n.getTimeZone().getID()
  }

  marketName(): string {
    try {
      return deviceInfo.marketName
    } catch {
      return ''
    }
  }

  // RNOH Image rewrites SVG data URIs to PNG without converting their bytes.
  async icon(svg: string): Promise<string> {
    const source = image.createImageSource(new util.TextEncoder().encodeInto(svg).buffer)
    const packer = image.createImagePacker()
    try {
      const png = await packer.packToData(source, { format: 'image/png', quality: 100 })
      return 'data:image/png;base64,' + base64.encodeToStringSync(new Uint8Array(png))
    } finally {
      await Promise.all([packer.release(), source.release()])
    }
  }

  async preference(key: string, operation: string, value: string): Promise<string> {
    const store = await preferences.getPreferences(this.ctx.uiAbilityContext, { name: 'orca_home' })
    if (operation === 'read') return await store.get(key, '') as string
    if (operation === 'remove') {
      await store.delete(key)
    } else if (operation === 'write') {
      await store.put(key, value)
    } else {
      throw new Error('Invalid preference operation')
    }
    await store.flush()
    return ''
  }

  link(url: string): void {
    if (!/^https:\/\/[^\s/@?#]+(?:\/[^\s]*)?$/.test(url)) return
    const document = this.document
    promptAction.showDialog({ title: '在浏览器中打开？', message: url,
      buttons: [{ text: '取消', color: '' }, { text: '打开', color: '' }]
    }).then(result => {
      if (result.index === 1 && document && this.document === document) {
        this.ctx.uiAbilityContext.openLink(url).catch(() => this.unsupported())
      }
    }).catch(() => {})
  }

  unsupported(): void {
    promptAction.showToast({ message: '暂时无法打开此页面' })
  }

  __onDestroy__(): void {
    if (this.document) this.close(this.document.key)
  }
}
