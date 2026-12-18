import { parseBotLinkTarget } from '../src/bots/bot-link-target'

export function redirectSystemPath({ path }: { path: string | null }): string | null {
  return path !== null && parseBotLinkTarget(path) !== null ? null : path
}
