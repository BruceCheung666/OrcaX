// Connector setup copy that names the bot's computer: a paired server by name, else this computer.
import { translate } from '@/i18n/i18n'

/** A server's sign-in pages open only in one of its bots' workspaces, so with none it needs one. */
export function botHostNeedsBotMessage(host: string): string {
  return translate('bots.host.createBotToConnect', 'Create a bot on {{host}} to connect this.', {
    host
  })
}
