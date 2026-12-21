import type { OpenInMainWindowRequest } from '../../../../shared/window-ownership/main-window-view-request'
import { openBotAutomation, openBotAutomations } from '@/components/bots/bot-automation-open'
import { isSettingsNavigationTarget } from '@/components/settings/navigation/settings-navigation-types'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { appStoreActions } from '@/store/actions'

function applyMainWindowViewRequest(request: OpenInMainWindowRequest): void {
  switch (request.view) {
    case 'settings':
      if (
        request.settingsTarget !== undefined &&
        isSettingsNavigationTarget(request.settingsTarget)
      ) {
        appStoreActions.openSettingsTarget(request.settingsTarget)
      }
      appStoreActions.openSettingsPage()
      break
    case 'tasks':
      appStoreActions.openTaskPage()
      break
    case 'automations':
      if (request.automationRunNavigation) {
        openBotAutomation(
          request.automationRunNavigation.hostId,
          request.automationRunNavigation.automationId,
          request.automationRunNavigation.runId
        )
      } else if (request.automationBotFilter) {
        openBotAutomations(request.automationBotFilter)
      } else {
        appStoreActions.openAutomationsPage()
      }
      break
    case 'skills':
      appStoreActions.openSkillsPage()
      break
    case 'mobile':
      appStoreActions.openMobilePage()
      break
    case 'plugins':
      appStoreActions.openPluginsPage()
      break
    case 'activity':
      appStoreActions.openActivityPage()
      break
    case 'artifacts':
      // Older clients can still request the retired artifacts page.
      break
    case 'app-update':
      appStoreActions.setUpdateCardCollapsed(false)
  }
}

/** Listen in the main window for app-wide views opened from secondary windows (project/workspace windows). */
export function installMainWindowViewRoutingListener(unsubs: (() => void)[]): void {
  if (!isMainWindow() || typeof window === 'undefined') {
    return
  }
  const onOpenMainView = window.api?.ui?.onOpenMainView
  if (onOpenMainView) {
    unsubs.push(onOpenMainView(applyMainWindowViewRequest))
  }
  const consumePending = window.api?.ui?.consumePendingOpenMainView
  if (consumePending) {
    void consumePending()
      .then((pending) => {
        if (pending) {
          applyMainWindowViewRequest(pending)
        }
      })
      .catch(() => {})
  }
}
