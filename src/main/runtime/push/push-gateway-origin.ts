import { orcaxServices } from '#shared/app-lifecycle/identity/orcax-services'
import { cleanCloudServiceOrigin } from '#shared/network/cloud-service-url'

export function resolvePushGatewayOrigin(env: NodeJS.ProcessEnv, packaged: boolean): string {
  if (!orcaxServices.hostedPush) {
    return ''
  }
  return cleanCloudServiceOrigin(env.ORCA_PUSH_GATEWAY_URL, !packaged) ?? 'https://push.onorca.dev'
}
