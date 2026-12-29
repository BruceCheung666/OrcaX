import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

const REDACTED_PUSH_ID_PATTERN = /^redacted:[0-9a-f]{64}$/

// Socket dismissals carry raw host ids, while redacted gateway pushes carry `redacted:<sha256(id)>`.
export function dismissNotificationIds(notificationId: string): readonly string[] {
  return REDACTED_PUSH_ID_PATTERN.test(notificationId)
    ? [notificationId]
    : [notificationId, `redacted:${bytesToHex(sha256(notificationId))}`]
}
