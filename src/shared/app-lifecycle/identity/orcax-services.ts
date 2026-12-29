import { orcaxServices } from './orcax-service-policy'

export { orcaxServices }

// Filter both eager and lazy groups, including groups that also contain local methods.
export function isOrcaXRpcAvailable(method: string): boolean {
  if (method.startsWith('orcaAccount.')) {
    return orcaxServices.accounts
  }
  if (method === 'pairing.provisionRelay' || method === 'pairing.renewPhonePass') {
    return orcaxServices.publicRelay
  }
  if (
    method === 'skills.share' ||
    method.startsWith('artifacts.') ||
    method.startsWith('botShare.') ||
    method.startsWith('sharedBots.') ||
    method.startsWith('bots.share.') ||
    method.startsWith('bots.teamShares.')
  ) {
    return orcaxServices.cloudSharing
  }
  if (
    method.startsWith('webhooks.') ||
    method.startsWith('bots.slack.') ||
    method.startsWith('bots.teams.') ||
    method.startsWith('bots.discord.') ||
    method.startsWith('bots.github.') ||
    method.startsWith('bots.linear.') ||
    method.startsWith('bots.connect.') ||
    method.startsWith('bots.connector.') ||
    method.startsWith('bots.avatar.slackIcon.') ||
    method.startsWith('connector.slackMirror.')
  ) {
    return orcaxServices.hostedConnectors
  }
  return true
}

const hostedBotConnectors = new Set(['github', 'slack', 'teams', 'discord', 'linear', 'webhooks'])

export function orcaXConnectorAvailable(id: string): boolean {
  return orcaxServices.hostedConnectors || !hostedBotConnectors.has(id)
}
