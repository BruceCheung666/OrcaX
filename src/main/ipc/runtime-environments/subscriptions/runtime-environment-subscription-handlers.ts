import { ipcMain } from 'electron'
import { registerRuntimeEnvironmentSubscriptionControls } from './runtime-environment-binary-payload'
import type {
  RuntimeEnvironmentSubscribeArgs,
  RuntimeEnvironmentSubscriptionHandlerDependencies
} from './runtime-environment-subscription-setup'
import { isTeammateViewSelector } from '../../../bots/team-share/teammate-view-caller'
import { subscribeRuntimeEnvironmentForDocument } from './runtime-environment-document-subscription'
import { electronDocumentEndpoint } from '../../../backend-desktop/electron-document-endpoint'

export function registerRuntimeEnvironmentSubscriptionHandlers(
  args: RuntimeEnvironmentSubscriptionHandlerDependencies
): void {
  ipcMain.handle(
    'runtimeEnvironments:subscribe',
    (event, subscribe: RuntimeEnvironmentSubscribeArgs) => {
      if (isTeammateViewSelector(subscribe.selector)) {
        throw new Error('Shared workspaces are unavailable.')
      }
      return subscribeRuntimeEnvironmentForDocument(
        args,
        electronDocumentEndpoint(event),
        subscribe
      )
    }
  )
  registerRuntimeEnvironmentSubscriptionControls(
    args.pendingSubscriptions,
    args.remoteRuntimeSubscriptions
  )
}
