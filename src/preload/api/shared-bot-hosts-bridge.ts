import type { PreloadApi } from '../api-types'

async function unavailable(): Promise<never> {
  throw new Error('Bot sharing is unavailable.')
}

export const sharedBotHostsApi = {
  list: async () => ({ hosts: [], sharing: false }),
  onChanged: () => () => {},
  sendAgain: unavailable,
  accept: unavailable,
  decline: unavailable
} satisfies PreloadApi['sharedBotHosts']
