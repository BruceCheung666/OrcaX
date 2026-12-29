import { RNApp, ResourceJSBundleProvider, RNOHCoreContext } from '@rnoh/react-native-openharmony'
import { webview } from '@kit.ArkWeb'
import { fileIo as fs } from '@kit.CoreFileKit'
import { getRNOHPackages } from '../PackageProvider'
import { DocumentSession, OrcaShell } from '../OrcaShell'
import { ClipboardReader } from '../Clipboard'

function documentOrigin(key: string): string {
  return 'https://' + key + '.orca.invalid/'
}

const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob: https:; font-src 'self' data:; media-src blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
// ArkWeb can report a healthy WebGL context while the terminal canvas stays blank.
const installer = "globalThis.__orcaTerminalWebgl=false;globalThis.orcaBridge={postMessage:json=>OrcaPage.postMessage(json),onmessage:null}"
const types: Record<string, string> = {
  'html': 'text/html', 'js': 'text/javascript', 'css': 'text/css', 'json': 'application/json',
  'woff2': 'font/woff2', 'png': 'image/png', 'webp': 'image/webp', 'svg': 'image/svg+xml', 'wasm': 'application/wasm'
}

class PageChannel {
  private session: DocumentSession
  constructor(session: DocumentSession) {
    this.session = session
  }

  postMessage(json: string): void {
    if (typeof json === 'string' && json.length <= 640 * 1024) this.session.shell.emit(this.session.key, 'message', json)
  }
}

@Component
struct Workspace {
  session!: DocumentSession
  @StorageLink('orcaPaintedDocument') private paintedKey: string = ''
  private controller: webview.WebviewController = new webview.WebviewController()

  aboutToAppear(): void {
    this.session.deliver = (json: string) => {
      this.controller.runJavaScript('globalThis.orcaBridge.onmessage({data:' + JSON.stringify(json) + '})')
        .catch(() => this.session.shell.emit(this.session.key, 'fault'))
    }
  }

  private serve(url: string): WebResourceResponse {
    const origin = documentOrigin(this.session.key)
    const response = new WebResourceResponse()
    response.setResponseCode(403)
    response.setReasonMessage('Forbidden')
    response.setResponseData('')
    if (!url.startsWith(origin)) return response
    const name = url.substring(origin.length).split('?')[0].split('#')[0] || 'index.html'
    const path = this.session.paths.get(name)
    if (!path) return response
    try {
      const file = fs.openSync(path, fs.OpenMode.READ_ONLY)
      try {
        const bytes = new ArrayBuffer(fs.statSync(file.fd).size)
        if (fs.readSync(file.fd, bytes) !== bytes.byteLength) return response
        response.setResponseData(bytes)
      } finally {
        fs.closeSync(file)
      }
      response.setResponseMimeType(types[name.substring(name.lastIndexOf('.') + 1)] ?? 'application/octet-stream')
      response.setResponseEncoding('utf-8')
      response.setResponseHeader([
        { headerKey: 'Content-Security-Policy', headerValue: policy },
        { headerKey: 'Referrer-Policy', headerValue: 'no-referrer' },
        { headerKey: 'Cache-Control', headerValue: 'no-store' },
        { headerKey: 'X-Content-Type-Options', headerValue: 'nosniff' }
      ])
      response.setResponseCode(200)
      response.setReasonMessage('OK')
    } catch {
      this.session.shell.emit(this.session.key, 'fault')
    }
    return response
  }

  build() {
    Web({ src: documentOrigin(this.session.key), controller: this.controller })
      .javaScriptAccess(true)
      .javaScriptProxy({
        object: new PageChannel(this.session),
        name: 'OrcaPage',
        methodList: ['postMessage'],
        controller: this.controller
      })
      .javaScriptOnDocumentStart([{ script: installer, scriptRules: [documentOrigin(this.session.key).slice(0, -1)] }])
      .fileAccess(false)
      .domStorageAccess(false)
      .onLoadIntercept(event => {
        const origin = documentOrigin(this.session.key)
        const url = event.data.getRequestUrl()
        if (!event.data.isMainFrame()) return !url.startsWith(origin)
        if (url === origin) return false
        if (event.data.isRequestGesture() && !event.data.isRedirect() && !url.startsWith(origin)) {
          this.session.shell.emit(this.session.key, 'navigation', url)
        }
        return true
      })
      .onInterceptRequest(event => {
        const request = event.request
        const url = request.getRequestUrl()
        // Only CSP-authorized passive images may leave the synthetic origin.
        if (!request.isMainFrame() && request.getRequestMethod() === 'GET' &&
          url.startsWith('https://') && !url.startsWith(documentOrigin(this.session.key))) {
          return null
        }
        return this.serve(url)
      })
      .opacity(this.paintedKey === this.session.key ? 1 : 0)
      .hitTestBehavior(this.paintedKey === this.session.key ? HitTestMode.Default : HitTestMode.None)
      .width('100%').height('100%')
  }
}

@Entry
@Component
struct Index {
  @StorageLink('RNOHCoreContext') private ctx: RNOHCoreContext | undefined = undefined
  @StorageLink('orcaDocument') private documentKey: string = ''
  @StorageLink('orcaCoveredDocument') private coveredKey: string = ''
  @StorageLink('orcaPaste') private pasteRequest: number = 0
  @StorageLink('orcaForegroundAlert') private foregroundAlert: string = ''
  @StorageLink('orcaAlertTop') private alertTop: number = 0

  onBackPress(): boolean {
    if (this.pasteRequest) {
      ClipboardReader.cancel()
      return true
    }
    if (!this.documentKey || this.documentKey === this.coveredKey) {
      if (!this.ctx) return false
      this.ctx.dispatchBackPress()
      return true
    }
    OrcaShell.active?.emit(this.documentKey, 'back')
    return true
  }

  build() {
    Stack() {
      if (this.ctx) {
        RNApp({
          rnInstanceConfig: {
            name: 'OrcaX',
            createRNPackages: getRNOHPackages,
            fontResourceByFontFamily: {},
            enableDebugger: false
          },
          appKey: 'OrcaX',
          jsBundleProvider: new ResourceJSBundleProvider(this.ctx.uiAbilityContext.resourceManager, 'index.bundle.js')
        })
      }
      if (this.documentKey && OrcaShell.active?.current(this.documentKey)) {
        Workspace({ session: OrcaShell.active!.current(this.documentKey)! })
          .visibility(this.documentKey === this.coveredKey ? Visibility.Hidden : Visibility.Visible)
      }
      if (this.foregroundAlert && this.documentKey && this.documentKey !== this.coveredKey) {
        Text(this.foregroundAlert)
          .width('90%').constraintSize({ maxWidth: 520 })
          .position({ x: '50%', y: this.alertTop }).translate({ x: '-50%' })
          .fontSize(16).maxLines(4).textOverflow({ overflow: TextOverflow.Ellipsis })
          .fontColor($r('sys.color.font_primary'))
          .padding(16).backgroundColor($r('sys.color.background_primary')).borderRadius(16)
          .onClick(() => OrcaShell.active?.emit(this.documentKey, 'dismissAlert'))
      }
      if (this.pasteRequest) {
        Stack() {
          Column({ space: 16 }) {
            PasteButton().onClick((_, result) => {
              if (result === PasteButtonOnClickResult.SUCCESS) {
                ClipboardReader.approve(this.pasteRequest)
              } else {
                ClipboardReader.cancel()
              }
            })
            Button($r('app.string.action_cancel')).buttonStyle(ButtonStyleMode.TEXTUAL)
              .onClick(() => ClipboardReader.cancel())
          }.padding(24).backgroundColor($r('sys.color.background_primary')).borderRadius(16)
        }.width('100%').height('100%').backgroundColor($r('sys.color.mask_primary'))
          .hitTestBehavior(HitTestMode.Default)
      }
    }.width('100%').height('100%')
  }
}
