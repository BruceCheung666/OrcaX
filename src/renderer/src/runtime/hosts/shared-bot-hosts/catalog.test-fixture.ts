import { bindSharedBotHostSnapshot, type SharedBotHostsChanged } from './shared-bot-host-catalog'

export function installSharedBotHostCatalog(onChange?: SharedBotHostsChanged): () => void {
  return bindSharedBotHostSnapshot(window.api.sharedBotHosts, onChange)
}
