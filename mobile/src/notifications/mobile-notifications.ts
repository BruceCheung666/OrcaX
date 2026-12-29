import { wasPushDismissed } from './dismissal/push-dismissal-watermarks'
import { AppState } from 'react-native'
import * as z from 'zod'
import { dismissNotificationIds } from './payload-identity/push-notification-ids'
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

import { requestNotificationCatchup } from './dismissal/push-dismissal-reconciliation'
import { dismissHostPushNotification } from './dismissal/push-socket-dismissal'
import type { DismissNotificationEvent } from './dismissal/desktop-notification-events'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { waitForPushFallback } from './push-registration/push-fallback'
import { getHostPushSupported, getHostPushSupportCompletion } from './push-registration'
import { deriveHostFingerprint } from './payload-identity/push-host-fingerprint'
import { presentForegroundPush } from './foreground-delivery/android-foreground-push'
import {
  DESKTOP_NOTIFICATION_CHANNEL_ID,
  ensureDesktopNotificationChannel
} from './foreground-delivery/desktop-notification-channel'
import { loadNotificationDeliveryPreferences } from './delivery-policy/notification-delivery-preferences'
import {
  allowsMobilePushDelivery,
  mobilePushAlertContent
} from '../../../src/shared/notifications/mobile-push-alert'
import { reservePhoneAlertCooldown } from '../../../src/shared/notifications/notification-burst-cooldown'
import type { MobileNotificationDispatchEvent } from '../../../src/main/runtime/push/notifications/runtime-mobile-notification-controller'

const identity = z.object({
  notificationId: z.string().min(1),
  notificationEpoch: z.string().min(1),
  notificationSeq: z.number().int().nonnegative()
})

const bannerEvent = identity.partial().extend({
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

type AlertEvent = z.infer<typeof bannerEvent>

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
  const fallbackController = new AbortController()
  const recentNotifications = new Map<string, number>()

  const hostFingerprint = deriveHostFingerprint(publicKeyB64) ?? hostId
  const pending = new Set<AlertEvent>()
  const active = () =>
    !disposed && AppState.currentState === 'active' && client.getState() === 'connected'

  async function presentBanner(event: AlertEvent): Promise<void> {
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

  async function present(event: MobileNotificationDispatchEvent): Promise<void> {
    const content = mobilePushAlertContent(event)
    if (!content) {
      return
    }
    const support = getHostPushSupportCompletion(hostId, client)
    const currentConnection = () =>
      !active() &&
      !disposed &&
      support !== null &&
      !support.signal.aborted &&
      getHostPushSupportCompletion(hostId, client) === support
    let noToken = false
    const isCurrent = () =>
      currentConnection() && (noToken || getHostPushSupported(hostId) === false)
    async function prepareFallback(): Promise<boolean> {
      noToken = false
      if (!currentConnection()) {
        return false
      }
      if (getHostPushSupported(hostId) !== false) {
        noToken = (await waitForPushFallback([support], fallbackController.signal)) === 'no-token'
      }
      return isCurrent()
    }
    if (!(await prepareFallback())) {
      return
    }
    const preferences = await loadNotificationDeliveryPreferences()
    if (!allowsMobilePushDelivery(preferences, event)) {
      return
    }
    if (!hostFingerprint || disposed) {
      return
    }
    if (
      event.emittedAt !== undefined &&
      !reservePhoneAlertCooldown(
        recentNotifications,
        event.attentionKey ?? event.worktreeId ?? 'global',
        event,
        event.emittedAt
      )
    ) {
      return
    }
    const channelId = `${DESKTOP_NOTIFICATION_CHANNEL_ID}${preferences.sound ? '' : '-silent'}`
    await ensureDesktopNotificationChannel()
    if (disposed) {
      return
    }
    await presentForegroundPush(
      JSON.stringify([hostFingerprint, event.notificationEpoch, event.notificationSeq]),
      {
        title: content.title,
        body: content.body,
        sound: preferences.sound ? 'default' : null,
        data: {
          kind: 'alert',
          hostFingerprint,
          notificationId: event.notificationId,
          notificationEpoch: event.notificationEpoch,
          notificationSeq: event.notificationSeq,
          worktreeId: event.worktreeId,
          paneKey: event.paneKey,
          executionHost: event.executionHost,
          source: content.source,
          ...(content.agentState ? { agentState: content.agentState } : {}),
          channelId
        }
      },
      prepareFallback,
      isCurrent
    )
  }

  const params = { includeDesktopSuppressed: true }
  const unsubscribeStream = client.subscribe('notifications.subscribe', params, (data: unknown) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: notifications.subscribe emits the runtime's dispatch/dismiss union or transport control frames, with no transformation of notification fields.
    const event = data as
      | MobileNotificationDispatchEvent
      | DismissNotificationEvent
      | { type: 'ready' | 'end' | 'error' }
    // Transport detaches the listener on unsubscribe, so any callback still running precedes disposal.
    if (event.type === 'ready') {
      // Use the watermark only to dismiss stale pushes; socket history must not become another OS delivery route.
      void requestNotificationCatchup(client, hostId, () => disposed).catch(() => {})
      return
    }
    if (!disposed && event.type === 'dismiss') {
      const target = event.dismissedDelivery ?? event
      for (const waiting of pending) {
        if (coversInAppAlert(waiting, target)) {
          pending.delete(waiting)
        }
      }
      dismissInAppAlerts((alert) => alert.hostId === hostId && coversInAppAlert(alert, target))
      void dismissHostPushNotification(event, hostId).catch(() => {})
    }
    if (!disposed && event.type === 'notification') {
      if (active()) {
        const parsed = bannerEvent.safeParse(event)
        if (parsed.success) {
          void presentBanner(parsed.data).catch(() => {})
        }
        return
      }
      void present(event).catch((error: unknown) => {
        console.warn('[push] Live notification presentation failed', error)
      })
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
    fallbackController.abort()
    unsubscribeStream()
  }
}
