import { credential } from './PairedComputers'
import { PickedMedia } from './PickedMedia'
import { OutgoingFiles } from './OutgoingFiles'
import { WorkspaceStore } from './WorkspaceStore'
import { ClipboardReader } from './Clipboard'
import { UITurboModule } from '@rnoh/react-native-openharmony'
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { util } from '@kit.ArkTS'
import { fileIo as fs } from '@kit.CoreFileKit'
import { deviceInfo, pasteboard } from '@kit.BasicServicesKit'
import { scanBarcode, scanCore } from '@kit.ScanKit'
import { promptAction, window } from '@kit.ArkUI'
import { preferences } from '@kit.ArkData'
import { i18n } from '@kit.LocalizationKit'
import { image } from '@kit.ImageKit'

const base64 = new util.Base64Helper()

export class DocumentSession {
  key: string
  paths: Map<string, string>
  shell: OrcaShell
  media: PickedMedia
  outgoing: OutgoingFiles

  constructor(key: string, paths: Map<string, string>, shell: OrcaShell, media: PickedMedia, outgoing: OutgoingFiles) {
    this.key = key
    this.paths = paths
    this.shell = shell
    this.media = media
    this.outgoing = outgoing
  }
  deliver: (json: string) => void = () => {}
}

export class OrcaShell extends UITurboModule {
  static active?: OrcaShell
  static foreground: boolean = true
  private document?: DocumentSession
  private store: WorkspaceStore = new WorkspaceStore()

  private focused(key: string): boolean {
    return OrcaShell.foreground && !!this.current(key) && AppStorage.get<string>('orcaCoveredDocument') !== key
  }

  pause(): void {
    AppStorage.setOrCreate('orcaForegroundAlert', '')
    ClipboardReader.cancel()
    this.document?.outgoing.suspend()
  }

  workspaceStore(host: string, table: string, action: string, data: string): Promise<string> {
    return this.store.run(this.ctx.uiAbilityContext, host, table, action, data)
  }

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
    this.pause()
    this.document?.media.close()
    const context = this.ctx.uiAbilityContext
    this.document = new DocumentSession(key, paths, this, new PickedMedia(context, key), new OutgoingFiles(context, key))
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
      const abandoned = /^orca-media-[a-f0-9]{32}-\d+$/.test(name) && !name.startsWith(document.media.prefix)
      if (/^orca-out-[a-f0-9]{32}-\d+$/.test(name) && !name.startsWith(document.outgoing.prefix)) {
        await fs.rmdir(path)
      } else if (abandoned || (/^orca-[a-f0-9]{64}(\.part)?$/.test(name) && !keep.has(path))) {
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

  foregroundAlert(key: string, text: string, top: number): void {
    if (!this.current(key)) return
    AppStorage.setOrCreate('orcaAlertTop', top)
    AppStorage.setOrCreate('orcaForegroundAlert', this.focused(key) ? text : '')
  }

  cover(key: string, covered: boolean): void {
    if (covered && this.current(key)) this.pause()
    if (this.current(key)) AppStorage.setOrCreate('orcaCoveredDocument', covered ? key : '')
  }

  close(key: string): void {
    if (!this.current(key)) return
    this.pause()
    this.document?.media.close()
    this.document = undefined
    OrcaShell.active = undefined
    AppStorage.setOrCreate('orcaDocument', '')
    AppStorage.setOrCreate('orcaPaintedDocument', '')
    AppStorage.setOrCreate('orcaCoveredDocument', '')
  }

  post(key: string, json: string): void {
    this.current(key)?.deliver(json)
  }

  private outgoing(key: string): OutgoingFiles {
    const document = this.current(key)
    if (!document || !this.focused(key)) throw new Error('Inactive document')
    return document.outgoing
  }

  async beginTransfer(key: string, id: number, name: string, limit: number): Promise<void> {
    return this.outgoing(key).begin(id, name, limit)
  }

  async writeTransfer(key: string, id: number, offset: number, data: string): Promise<void> {
    return this.outgoing(key).write(id, offset, data)
  }

  async presentTransfer(key: string, id: number, action: string, detail: string): Promise<boolean> {
    return this.outgoing(key).present(id, action, detail)
  }

  discardTransfer(key: string, id: number): void {
    this.current(key)?.outgoing.discard(id)
  }

  async pickMedia(key: string, source: string, limit: number, maxBytes: number): Promise<string> {
    const document = this.current(key)
    if (!document) throw new Error('Closed document')
    return document.media.pick(source, limit, maxBytes)
  }

  async readMedia(key: string, id: string, offset: number, length: number): Promise<string> {
    const document = this.current(key)
    if (!document) throw new Error('Closed document')
    return document.media.read(id, offset, length)
  }

  releaseMedia(key: string, id: string): void {
    this.current(key)?.media.release(id)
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
    return ClipboardReader.text()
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

  private openingLink: boolean = false

  async link(key: string, url: string): Promise<boolean> {
    if (this.openingLink || !this.focused(key)) return false
    const mail = /^mailto:[^\s?#]+(?:\?[^\s]*)?$/i.test(url)
    if ((!mail && !/^https?:\/\/[^\s/@?#]+(?:\/[^\s]*)?$/i.test(url)) ||
      /[\u0000-\u001f\u007f]/.test(url) || url.length > 16384) {
      this.unsupported()
      return false
    }
    this.openingLink = true
    try {
      const context = this.ctx.uiAbilityContext
      const ui = (await window.getLastWindow(context)).getUIContext()
      if (!this.focused(key)) return false
      const choice = await ui.getPromptAction().showDialog({
        title: mail ? $r('app.string.open_mail') : $r('app.string.open_link'),
        message: url,
        buttons: [
          { text: $r('app.string.action_cancel'), color: $r('sys.color.font_primary') },
          { text: $r('app.string.action_open'), color: $r('sys.color.font_primary') }
        ]
      })
      if (choice.index !== 1 || !this.focused(key)) return false
      if (mail) {
        await context.startAbility({ action: 'ohos.want.action.sendToData', uri: url })
      } else {
        await context.openLink(url)
      }
      return true
    } catch (error) {
      if (this.current(key) && (error as Error).message !== 'cancel') this.unsupported()
      return false
    } finally {
      this.openingLink = false
    }
  }

  unsupported(): void {
    promptAction.showToast({ message: '暂时无法打开此页面' })
  }

  __onDestroy__(): void {
    if (this.document) this.close(this.document.key)
  }
}
