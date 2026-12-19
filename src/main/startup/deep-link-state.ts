import { formatBotDeepLink, parseBotDeepLink, type BotDeepLink } from '../../shared/bot-deep-link'

export class DeepLinkState {
  private pendingBotLink: BotDeepLink | null = null

  accepts(url: string): boolean {
    return parseBotDeepLink(url) !== null
  }

  capture(argv: readonly string[], publish?: () => void): boolean {
    let captured = false
    for (const value of argv) {
      const link = parseBotDeepLink(value)
      if (link) {
        this.pendingBotLink = link
        captured = true
      }
    }
    if (captured) {
      publish?.()
    }
    return captured
  }

  consumeBotLink(): BotDeepLink | null {
    const link = this.pendingBotLink
    this.pendingBotLink = null
    return link
  }

  drainArguments(): string[] {
    const bot = this.consumeBotLink()
    return bot ? [formatBotDeepLink(bot)] : []
  }
}
