import type { ProfilePreferences } from '../../persistence/loading-store/profile-preferences/profile-preferences'
import { resolvePushGatewayOrigin } from '../../../shared/network/cloud-service-url'
import { DesktopPushService } from './desktop-push-service'
import type { DesktopPushServiceOptions } from './desktop-push-configuration'

export function watchDesktopPushService(
  store: Pick<ProfilePreferences, 'getSettings' | 'onSettingsChanged'>,
  options: Pick<DesktopPushServiceOptions, 'runtime' | 'runtimeRpc' | 'coverage'>
): () => void {
  let current: DesktopPushService | null = null
  let origin: string | null = null
  const apply = () => {
    const next = resolvePushGatewayOrigin(store.getSettings().selfHostedPushUrl)
    if (origin === next) {
      return
    }
    current?.stop()
    origin = next
    current = next ? DesktopPushService.create({ ...options, gatewayUrl: next }) : null
    current?.start()
  }
  apply()
  const unsubscribe = store.onSettingsChanged(apply)
  return () => {
    unsubscribe()
    current?.stop()
  }
}
