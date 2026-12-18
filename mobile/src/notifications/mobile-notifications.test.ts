import { afterEach, expect, it, vi } from 'vitest'
import { createFakeRpcClient } from '../mobile-web-shell/test-support/bridge-host-test-fakes'
import { savePushNotificationsEnabled } from '../storage/preferences'
import { saveInAppNotificationsEnabled } from './delivery-policy/in-app-notification-preference'
import { setNotificationViewingWorkspace } from './delivery-policy/notification-viewing-policy'
import { currentInAppAlert, dismissInAppAlerts } from './foreground-delivery/foreground-alerts'
import { foregroundNotificationBehavior } from './foreground-delivery/push-receive'
import { subscribeToDesktopNotifications } from './mobile-notifications'
import { deriveHostFingerprint } from './payload-identity/push-host-fingerprint'

const storage = new Map<string, string>()
const host = { id: 'studio', publicKeyB64: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' }
const app = vi.hoisted(() => ({
  currentState: 'active',
  addEventListener: () => ({ remove() {} })
}))

vi.mock('react-native', () => ({ AppState: app, Platform: { OS: 'ios' } }))
vi.mock('expo-notifications', () => ({ getPresentedNotificationsAsync: async () => [] }))
vi.mock('../host-catalog/host-store', () => ({ loadHostCatalog: async () => [host] }))
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => void storage.set(key, value)
  }
}))

function open() {
  const client = createFakeRpcClient()
  const close = subscribeToDesktopNotifications(client, host.id, host.publicKeyB64)
  return { close, emit: client.streams[0]!.emit }
}

function alert(seq: number) {
  return {
    type: 'notification',
    source: 'agent-task-complete',
    agentState: 'waiting',
    title: 'Permission needed',
    body: 'Review command',
    worktreeId: 'workspace-' + seq,
    notificationEpoch: 'boot',
    notificationId: 'attention-' + seq,
    notificationSeq: seq
  }
}

function push(seq: number) {
  const data = {
    ...alert(seq),
    hostFingerprint: deriveHostFingerprint(host.publicKeyB64),
    notificationId: 'redacted:' + 'a'.repeat(64)
  }
  return foregroundNotificationBehavior({
    request: { trigger: { type: 'push' }, content: { title: 'Orca', body: 'Open app', data } }
  })
}

function drain() {
  return new Promise<void>((resolve) => setImmediate(resolve))
}

afterEach(async () => {
  app.currentState = 'active'
  setNotificationViewingWorkspace(null)
  await saveInAppNotificationsEnabled(true)
  dismissInAppAlerts()
  storage.clear()
})

it('shows a live alert without push consent, then delivers each sequence only once across both channels', async () => {
  const { emit, close } = open()
  emit(alert(1))
  await drain()
  expect(currentInAppAlert()).toMatchObject({ hostId: 'studio', worktreeId: 'workspace-1' })
  await savePushNotificationsEnabled(true)
  expect((await push(1)).shouldShowBanner).toBe(false)
  dismissInAppAlerts()
  expect((await push(2)).shouldShowBanner).toBe(true)
  emit(alert(2))
  await drain()
  expect(currentInAppAlert()).toBeNull()
  close()
})

it('cancels an arriving alert when dismissed or disconnected during the preference read', async () => {
  const { emit, close } = open()
  emit(alert(3))
  emit({ ...alert(3), type: 'dismiss' })
  await drain()
  expect(currentInAppAlert()).toBeNull()
  emit(alert(4))
  close()
  await drain()
  expect(currentInAppAlert()).toBeNull()
})

it('keeps background, viewed and opted-out events out of the foreground queue', async () => {
  const { emit, close } = open()
  app.currentState = 'background'
  emit(alert(5))
  app.currentState = 'active'
  setNotificationViewingWorkspace({ hostId: 'studio', worktreeId: 'workspace-6' })
  emit(alert(6))
  await drain()
  expect(currentInAppAlert()).toBeNull()
  await saveInAppNotificationsEnabled(false)
  emit(alert(7))
  await drain()
  expect(currentInAppAlert()).toBeNull()
  close()
})
