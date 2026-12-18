import { AppState } from 'react-native'
import * as z from 'zod'
import { requestNotificationCatchup } from './dismissal/push-dismissal-reconciliation'
import { dismissHostPushNotification } from './dismissal/push-socket-dismissal'
import { wasPushDismissed } from './dismissal/push-dismissal-watermarks'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { dismissNotificationIds } from './payload-identity/push-notification-ids'
import { deriveHostFingerprint } from './payload-identity/push-host-fingerprint'
import { loadNotificationDeliveryPreferences } from './delivery-policy/notification-delivery-preferences'
import { loadInAppNotificationsEnabled } from './delivery-policy/in-app-notification-preference'
import { shouldSuppressNotificationWhileViewing } from './delivery-policy/notification-viewing-policy'
import {
  coversInAppAlert,
  dismissInAppAlerts,
  enqueueInAppAlert
} from './foreground-delivery/foreground-alerts'
import {
  allowsMobilePushAlertKind,
  mapPushAgentState
} from '../../../src/shared/notifications/mobile-push-alert'
import { MOBILE_PUSH_SOURCES } from '../../../src/shared/notifications/mobile-push-contract'
import { sliceAtGraphemeCodeUnitLimit } from '../../../src/shared/text/surrogate-safe-text-slice'

const identity = z.object({
  notificationId: z.string().min(1),
  notificationEpoch: z.string().min(1),
  notificationSeq: z.number().int().nonnegative()
})

const desktopEvent = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  identity.partial().extend({
    type: z.literal('dismiss'),
    notificationId: identity.shape.notificationId,
    dismissedDelivery: identity.optional()
  }),
  identity.partial().extend({
    type: z.literal('notification'),
    source: z.enum([...MOBILE_PUSH_SOURCES, 'test']),
    title: z.string(),
    body: z.string(),
    agentState: z.string().optional(),
    desktopAllowed: z.boolean().optional(),
    emittedAt: z.number().optional(),
    attentionKey: z.string().optional(),
    worktreeId: z.string().optional(),
    paneKey: z.string().optional(),
    executionHost: z.string().optional()
  })
])

type AlertEvent = Extract<z.infer<typeof desktopEvent>, { type: 'notification' }>

async function alreadyDismissed(event: AlertEvent, hostFingerprint: string): Promise<boolean> {
  const { notificationId, notificationEpoch, notificationSeq } = event
  if (!notificationId || !notificationEpoch || notificationSeq === undefined) {
    return false
  }
  const checks = dismissNotificationIds(notificationId).map((id) =>
    wasPushDismissed({ hostFingerprint, notificationEpoch, notificationSeq, notificationId: id })
  )
  return (await Promise.all(checks)).some(Boolean)
}

function clip(text: string, limit: number): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > limit ? sliceAtGraphemeCodeUnitLimit(line, limit - 1) + '…' : line
}

export function subscribeToDesktopNotifications(
  client: RpcClient,
  hostId: string,
  publicKeyB64: string
): () => void {
  let disposed = false
  const hostFingerprint = deriveHostFingerprint(publicKeyB64) ?? hostId
  const pending = new Set<AlertEvent>()
  const active = () =>
    !disposed && AppState.currentState === 'active' && client.getState() === 'connected'

  async function present(event: AlertEvent): Promise<void> {
    if (
      !active() ||
      event.desktopAllowed === false ||
      mapPushAgentState(event.source, event.agentState) === undefined
    ) {
      return
    }
    const title = clip(event.title, 80)
    const body = clip(event.body, 180)
    if (!title && !body) {
      return
    }
    const alert = { ...event, hostId, hostFingerprint, title, body }
    pending.add(event)
    try {
      const [preferences, dismissed] = await Promise.all([
        loadNotificationDeliveryPreferences(),
        alreadyDismissed(event, hostFingerprint).catch(() => false)
      ])
      if (
        dismissed ||
        !(await loadInAppNotificationsEnabled()) ||
        !active() ||
        !pending.has(event) ||
        !allowsMobilePushAlertKind(preferences, event.source, event.agentState) ||
        shouldSuppressNotificationWhileViewing(event, hostId, preferences.suppressWhileViewing)
      ) {
        return
      }
      enqueueInAppAlert(alert)
    } finally {
      pending.delete(event)
    }
  }

  const unsubscribe = client.subscribe('notifications.subscribe', {}, (data: unknown) => {
    if (disposed) {
      return
    }
    const parsed = desktopEvent.safeParse(data)
    if (!parsed.success) {
      return
    }
    const event = parsed.data
    if (event.type === 'ready') {
      // Reconcile tray dismissals only. Reconnecting must not replay old alerts.
      void requestNotificationCatchup(client, hostId, () => disposed).catch(() => {})
    } else if (event.type === 'dismiss') {
      const target = event.dismissedDelivery ?? event
      for (const waiting of pending) {
        if (coversInAppAlert(waiting, target)) {
          pending.delete(waiting)
        }
      }
      dismissInAppAlerts((alert) => alert.hostId === hostId && coversInAppAlert(alert, target))
      void dismissHostPushNotification(event, hostId).catch(() => {})
    } else {
      void present(event).catch(() => {})
    }
  })

  function clear(): void {
    pending.clear()
    dismissInAppAlerts((alert) => alert.hostId === hostId)
  }
  const appState = AppState.addEventListener('change', (next) => {
    if (next !== 'active') {
      clear()
    }
  })
  return () => {
    disposed = true
    appState.remove()
    clear()
    unsubscribe()
  }
}
