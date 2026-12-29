import { pasteboard } from '@kit.BasicServicesKit'

type PasteResult = pasteboard.PasteData | null

// Cross-app reads use a single-use system PasteButton, never a standing clipboard permission.
export class ClipboardReader {
  private static next: number = 0
  private static finish?: (data: PasteResult) => void
  private static image?: pasteboard.PasteData
  private static expiry: number = 0

  static cancel(): void {
    ClipboardReader.finish?.(null)
    ClipboardReader.image = undefined
    clearTimeout(ClipboardReader.expiry)
  }

  static async approve(request: number): Promise<void> {
    const finish = ClipboardReader.finish
    if (!finish || AppStorage.get<number>('orcaPaste') !== request) return
    const data = await pasteboard.getSystemPasteboard().getData().catch(() => null)
    if (finish === ClipboardReader.finish) finish(data)
  }

  private static async read(): Promise<PasteResult> {
    ClipboardReader.cancel()
    return new Promise<PasteResult>((resolve) => {
      const timeout = setTimeout(() => ClipboardReader.cancel(), 30000)
      ClipboardReader.finish = (data: PasteResult): void => {
        clearTimeout(timeout)
        ClipboardReader.finish = undefined
        AppStorage.setOrCreate('orcaPaste', 0)
        resolve(data)
      }
      AppStorage.setOrCreate('orcaPaste', ++ClipboardReader.next)
    })
  }

  static async text(): Promise<string> {
    const data = await ClipboardReader.read()
    if (!data) throw new Error('Paste cancelled')
    const text = data.hasType(pasteboard.MIMETYPE_TEXT_PLAIN) ? data.getPrimaryText() : ''
    if (!text) {
      // A terminal probes text first and then asks for the same paste as a staged image.
      ClipboardReader.image = data
      ClipboardReader.expiry = setTimeout(() => { ClipboardReader.image = undefined }, 3000)
    }
    return text || ''
  }

  static async takeImage(): Promise<PasteResult> {
    const image = ClipboardReader.image
    ClipboardReader.image = undefined
    return image ?? ClipboardReader.read()
  }
}
