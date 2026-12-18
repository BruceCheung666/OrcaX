import type { PreloadApi } from '../api-types'

export const slackHandOffApi = {
  redeem: async () => {
    throw new Error('Hosted Slack connections are unavailable.')
  }
} satisfies PreloadApi['slackHandOff']
