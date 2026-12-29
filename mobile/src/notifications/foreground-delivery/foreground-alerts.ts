import { reservePhoneAlertCooldown } from '../../../../src/shared/notifications/notification-burst-cooldown'
import { dismissNotificationIds } from '../payload-identity/push-notification-ids'
import type { OrcaPushPayload } from '../payload-identity/push-payload'

export type InAppAlert = OrcaPushPayload & {
  hostId: string
  title: string
  body: string
  attentionKey?: string
  emittedAt?: number
}

const recent = new Set<string>()
const cooldowns = new Map<string, number>()
const subscribers = new Set<() => void>()
let queue: InAppAlert[] = []

// A push may redact its id. The sequence is unique within the host's epoch on both transports.
export function claimForegroundAlert(payload: OrcaPushPayload): boolean {
  const seq = payload.notificationSeq
  if (
    !payload.notificationEpoch ||
    typeof seq !== 'number' ||
    !Number.isSafeInteger(seq) ||
    seq < 0
  ) {
    return true
  }
  const key = JSON.stringify([payload.hostFingerprint, payload.notificationEpoch, seq])
  if (recent.has(key)) {
    return false
  }
  recent.add(key)
  if (recent.size > 512) {
    const oldest = recent.values().next().value
    if (oldest !== undefined) {
      recent.delete(oldest)
    }
  }
  return true
}

export function subscribeInAppAlerts(listener: () => void): () => void {
  subscribers.add(listener)
  return () => subscribers.delete(listener)
}

export function currentInAppAlert(): InAppAlert | null {
  return queue[0] ?? null
}

function publish(next: InAppAlert[]): void {
  const previous = queue[0]
  queue = next
  if (queue[0] !== previous) {
    for (const listener of subscribers) {
      listener()
    }
  }
}

export function enqueueInAppAlert(alert: InAppAlert): void {
  const scope = JSON.stringify([
    alert.hostFingerprint,
    alert.executionHost,
    alert.attentionKey ?? alert.worktreeId ?? alert.notificationId ?? alert.source
  ])
  if (
    !claimForegroundAlert(alert) ||
    !reservePhoneAlertCooldown(cooldowns, scope, alert, alert.emittedAt ?? Date.now())
  ) {
    return
  }
  // Keep the current tap target steady. A burst should not leave a backlog of stale banners.
  publish(queue.length < 4 ? [...queue, alert] : [queue[0]!, ...queue.slice(-2), alert])
}

export function dismissInAppAlerts(matches: (alert: InAppAlert) => boolean = () => true): void {
  publish(queue.filter((alert) => !matches(alert)))
}

type AlertIdentity = Pick<
  OrcaPushPayload,
  'notificationId' | 'notificationEpoch' | 'notificationSeq'
>

export function coversInAppAlert(alert: AlertIdentity, target: AlertIdentity): boolean {
  if (!target.notificationId || !alert.notificationId) {
    return false
  }
  return (
    (target.notificationId === alert.notificationId ||
      (target.notificationId.startsWith('redacted:') &&
        dismissNotificationIds(alert.notificationId).includes(target.notificationId))) &&
    (!target.notificationEpoch || target.notificationEpoch === alert.notificationEpoch) &&
    (target.notificationSeq === undefined ||
      alert.notificationSeq === undefined ||
      alert.notificationSeq <= target.notificationSeq)
  )
}
