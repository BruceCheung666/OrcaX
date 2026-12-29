import { Alert, Dimensions, Platform } from 'react-native'
import { subscribeToDesktopNotifications } from '../src/notifications/mobile-notifications'
import {
  currentInAppAlert,
  dismissInAppAlerts,
  subscribeInAppAlerts
} from '../src/notifications/foreground-delivery/foreground-alerts'
import {
  sessionOfPageLocation,
  setNotificationViewingWorkspace
} from '../src/notifications/delivery-policy/notification-viewing-policy'
import { spacing } from '../src/theme/mobile-theme'
import { getResponsiveLayoutMetrics } from '../src/layout/responsive-layout-metrics'
import { readvertiseOnPageChange } from '../src/transport/connection/mobile-runtime-capability-negotiation'
import { exchangePairingTicket } from '../src/pairing/pairing-ticket-exchange'
import {
  finalizeMobilePairingCredential,
  registerFreshMobileDeviceKey
} from '../src/pairing/mobile-device-key-registration'
import { prepareMobileDeviceKeyAuthSession } from '../src/transport/encryption/mobile-device-key-auth-session'
import { connect } from '../src/transport/rpc/direct-rpc-connect'
import { createConnectionLogStore } from '../src/diagnostics/connection/connection-log-buffer'
import {
  connectionLogStore,
  recordConnectionClientSessionStart
} from '../src/diagnostics/connection/persisted-connection-log-store'
import { runRpcOperation } from '../src/transport/rpc/rpc-operation'
import { hostStatusSchema } from '../src/transport/hosts/host-status-reply-schema'
import { evaluateCompat } from '../src/transport/connection/protocol-compat'
import { notePageVersion } from '../src/transport/connection/mobile-page-client-capabilities'
import { encodeBase64Bytes } from '../src/transport/encryption/base64-byte-codec'
import { evaluateMobileWebBundleCompat } from '../src/transport/web-bundle/mobile-web-bundle-compat'
import { mobileWebBundleManifestRead } from '../src/transport/web-bundle/mobile-web-bundle-operations'
import { fetchMobileWebBundle } from '../src/transport/web-bundle/mobile-web-bundle-fetch'
import { shellDownloadedAssets } from '../src/transport/web-bundle/mobile-web-bundle-reply-schemas'
import { deriveHostCacheKey } from '../src/mobile-web-shell/generations/host-cache-key'
import { createBridgeHost } from '../src/mobile-web-shell/host-bridge/bridge-host'
import {
  isHostWorkspaceStorageKey,
  pageRouteWorkspace
} from '../src/mobile-web-shell/page-storage/page-storage-keys'
import { BRIDGE_OPEN_ROUTE_PARAM } from '../src/mobile-web-shell/bridge/page-lifecycle/bridge-route-update'
import { shellScreenRoute } from '../src/mobile-web-shell/routing/shell-screen-route'
import { cancelledShellNavigationTarget } from '../src/mobile-web-shell/routing/cancelled-navigation-target'
import {
  clientIdForStoredToken,
  migratedDeviceTokenFor
} from '../src/host-credentials/mobile-device-key'
import { matchesRoutePattern } from '../src/mobile-web-shell/routing/page-route-policy'
import { writeMirroredStorage } from '../src/storage/mirrored-storage-keys'
import { translate } from '../src/i18n/mobile-i18n'
import preferences, { chatTextKey, pagePreferences } from './platform/preferences'
import { triggerSelection } from './platform/services'
import { workspaceHostRoute } from './platform/navigation'
import {
  createWorkspaceDevice,
  harmonyRouteView,
  harmonyWorkspaceClient
} from './platform/workspace'
import { recordHostOpened } from './computers'
import { shell, getRandomValues } from './crypto'

export class ConnectionError extends Error {}

const noop = () => {}
// The page multiplies 17px chat prose by size / 14. Keep the phone scale on Harmony tablets.
const tabletChatText = JSON.stringify({ size: 14, lineSpacing: 'default', v: 2 })
const sessionId = () =>
  Array.from(getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

async function install(client, status, signal, report) {
  const opened = await runRpcOperation(client, mobileWebBundleManifestRead, null)
  const { manifest } = opened
  const verdict = evaluateMobileWebBundleCompat({
    hostCapabilities: status.capabilities ?? [],
    hostStatus: status,
    manifest
  })
  if (
    verdict.kind !== 'ok' ||
    manifest.entrypoint !== 'index.html' ||
    !manifest.routes.some((r) => r.pathname === '/h/[hostId]')
  ) {
    throw new ConnectionError(
      translate(
        'webShell.pageRouteUnavailable.updateMessageNoHost',
        'This screen needs a newer Orca.'
      )
    )
  }
  const wanted = shellDownloadedAssets(manifest)
  const files = new Map(wanted.map((asset) => [asset.path, asset.sha256]))
  if (files.size !== wanted.length || !files.has(manifest.entrypoint)) {
    throw new ConnectionError(
      translate(
        'webShell.shellStateScreen.downloadFailed',
        'The latest app could not be downloaded from this host.'
      )
    )
  }
  const { assets } = await fetchMobileWebBundle({
    client,
    opened,
    signal,
    reusable: { has: () => true, check: (asset) => shell.cached(asset.sha256, asset.byteLength) },
    onProgress: ({ receivedBytes, totalBytes }) =>
      report(
        translate('webShell.shellStateScreen.downloadingLatestApp', 'Downloading the latest app') +
          ' ' +
          Math.floor((receivedBytes * 100) / Math.max(1, totalBytes)) +
          '%'
      )
  })
  report(translate('webShell.shellStateScreen.openingWorkspace', 'Opening workspace'))
  for (const [path, bytes] of assets) {
    const hash = files.get(path)
    const size = 192 * 1024
    for (let offset = 0; offset < bytes.length || offset === 0; offset += size) {
      if (signal.aborted) {
        throw new Error('Cancelled')
      }
      await shell.write(
        hash,
        offset,
        encodeBase64Bytes(bytes.subarray(offset, offset + size)),
        offset + size >= bytes.length
      )
    }
  }
  return { manifest, files }
}

export async function openSession({
  offer,
  resume,
  sharedClient,
  route,
  workspaceStorage,
  readPresentation,
  signal,
  report,
  exit,
  openHostRoute,
  listen,
  remember
}) {
  const fresh = !sharedClient
  const id = deriveHostCacheKey(offer.publicKeyB64)
  const hostPath = '/h/' + id
  let screen = route ?? { pathname: hostPath, params: {} }
  if (screen.pathname.split('/')[2] !== id) {
    throw new ConnectionError(
      translate(
        'webShell.shellStateScreen.documentLoadFailedDetail',
        'The page could not be loaded.'
      )
    )
  }
  const key = sessionId()
  // A new pairing may share a public key with a saved computer, but never its diagnostics.
  const logs = fresh ? createConnectionLogStore() : undefined
  let client, host, timer, subscription, unwatch, unsubscribe, device
  let stopNotifications, stopNotices, viewedSession
  let covered = false
  let detail, editReturn
  function publishRoute(next) {
    screen = next
    host.publishRoute(screen)
  }
  const close = () => {
    clearTimeout(timer)
    subscription?.remove()
    stopNotices?.()
    stopNotifications?.()
    setNotificationViewingWorkspace(null)
    unwatch?.()
    unsubscribe?.()
    host?.dispose()
    device?.dispose()
    if (fresh) {
      client?.close()
    }
    shell.close(key)
  }
  signal.addEventListener('abort', close, { once: true })
  async function authenticate(token, sessionKey) {
    if (signal.aborted) {
      throw new Error('Cancelled')
    }
    if (!sharedClient && !logs) {
      recordConnectionClientSessionStart(id)
    }
    client =
      sharedClient ??
      connect(offer.endpoint, token, offer.publicKeyB64, {
        hostId: id,
        onLog: (entry) => (logs ?? connectionLogStore).append(id, entry),
        prepareDeviceKeyAuth: sessionKey
          ? (allowDeviceKey) =>
              prepareMobileDeviceKeyAuthSession({ allowDeviceKey, deviceToken: token, sessionKey })
          : undefined
      })
    const result = await client.sendRequest('status.get', {}, { timeoutMs: 15000 })
    if (!result.ok || !client.getTranscriptHashB64?.()) {
      throw new ConnectionError(
        translate('diagnostics.analysis.repairPhone', 'Re-pair this phone.')
      )
    }
    const status = hostStatusSchema.parse(result.result)
    if (
      evaluateCompat({
        desktopProtocolVersion: status.protocolVersion,
        desktopMinCompatibleMobileVersion: status.minCompatibleMobileVersion
      }).kind !== 'ok'
    ) {
      throw new ConnectionError(
        translate('webShell.pageRouteUnavailable.updateTitle', 'Update Orca')
      )
    }
    return status
  }
  try {
    let status = await authenticate(offer.deviceToken, resume?.registeredKey)
    let token = offer.deviceToken
    let temporary = resume
    if (fresh && !resume && !signal.aborted) {
      const { v, endpoint, publicKeyB64, deviceToken: ticket } = offer
      const { deviceToken, registeredKey } = await finalizeMobilePairingCredential({
        platform: Platform.OS,
        client,
        capabilities: status.capabilities,
        ticket,
        registerDeviceKey: registerFreshMobileDeviceKey,
        exchangeTicket: () => exchangePairingTicket({ client, status, ticket, log: noop })
      })
      token = registeredKey ? migratedDeviceTokenFor(registeredKey.deviceId) : deviceToken
      if (token !== ticket) {
        client.close()
        status = await authenticate(token, registeredKey)
      }
      const pairing = {
        name: status.machineName || 'OrcaX',
        offer: { v, endpoint, publicKeyB64, scope: 'mobile', deviceToken: token },
        registeredKey
      }
      if (!signal.aborted && !(await remember?.(pairing))) {
        temporary = pairing
      }
    }
    if (signal.aborted) {
      return
    }
    report(translate('webShell.shellStateScreen.checkingHost', 'Checking host'))
    const [{ manifest, files }, settings] = await Promise.all([
      install(client, status, signal, report),
      preferences.multiGet([...pagePreferences.keys()]).catch(() => [])
    ])
    if (signal.aborted) {
      return
    }
    const view = harmonyRouteView(manifest.routes, hostPath, !temporary)
    if (
      !view.ownsHostArea ||
      !view.pageRoutes.some((pattern) => matchesRoutePattern(screen.pathname, pattern))
    ) {
      throw new ConnectionError(
        translate(
          'host.edit.updateStepsDesktop',
          'On the computer, open Orca and check for updates.'
        )
      )
    }
    if (fresh) {
      unwatch = readvertiseOnPageChange(id, client)
      stopNotifications = subscribeToDesktopNotifications(client, id, offer.publicKeyB64)
    }
    notePageVersion(id, manifest.pageVersion ?? 0)
    unsubscribe = client.onStateChange((state) => {
      if (state === 'auth-failed') {
        exit(
          translate(
            'diagnostics.connectionDiagnosticsView.status.authFailed',
            'Needs pairing again'
          )
        )
      }
    })
    const storage = Object.create(null)
    const { width, height } = Dimensions.get('screen')
    const { isTabletLayout } = getResponsiveLayoutMetrics(width, height)
    if (isTabletLayout) {
      storage[chatTextKey] = tabletChatText
    }
    for (const [name, value] of settings) {
      const normalized = pagePreferences.get(name)?.(value)
      if (normalized != null) {
        storage[name] = normalized
      }
    }
    const failed = () =>
      exit(
        translate(
          'webShell.shellStateScreen.documentLoadFailed',
          'The downloaded app could not be opened.'
        )
      )
    // Rotation can change the window while the desktop bundle is downloading.
    const { colorScheme, safeAreaInsets, uiLocale } = readPresentation()
    let foreground = true
    const isFocused = () => foreground && !covered && !signal.aborted
    function updateViewing() {
      setNotificationViewingWorkspace(
        isFocused() && viewedSession ? { hostId: id, ...viewedSession } : null
      )
    }
    // ArkWeb sits above the React Native scene. Mirror the same banner without exposing it to the page.
    let visibleNotice
    function updateNotice() {
      visibleNotice = isFocused() ? currentInAppAlert() : null
      const text = visibleNotice
        ? [visibleNotice.title, visibleNotice.body].filter(Boolean).join('\n')
        : ''
      shell.foregroundAlert(key, text, readPresentation().safeAreaInsets.top + spacing.sm)
    }
    device = createWorkspaceDevice({
      shell,
      key,
      id,
      client,
      grants: view.routeGrants,
      workspaceStorage,
      isFocused
    })
    function leave() {
      confirmLeave(() => exit())
    }
    function confirmLeave(onLeave) {
      const unsaved =
        temporary &&
        [...workspaceStorage.keys()].some((name) => name.startsWith('orca:terminalDrafts:'))
      if (!unsaved) {
        onLeave()
        return
      }
      const zh = uiLocale.startsWith('zh')
      Alert.alert(
        zh ? '要退出临时连接吗？' : 'Leave this temporary connection?',
        zh
          ? '退出后，这次连接中未发送的聊天草稿会丢失。'
          : 'Leaving will discard unsent chat drafts from this connection.',
        [
          { text: translate('common.cancel', 'Cancel'), style: 'cancel' },
          { text: zh ? '舍弃并退出' : 'Discard and leave', style: 'destructive', onPress: onLeave }
        ]
      )
    }
    const profile = {
      id,
      name: offer.personalName ?? (status.machineName || offer.name || 'OrcaX'),
      personalName: offer.personalName,
      lastKnownMachineName: status.machineName || offer.lastKnownMachineName,
      endpoint: offer.endpoint,
      lastConnected: Date.now()
    }
    host = createBridgeHost({
      client: harmonyWorkspaceClient(client),
      sessionId: key,
      buildId: manifest.buildId,
      sessionEstablished: false,
      route: screen,
      ...view,
      uiLocale,
      colorScheme,
      safeAreaInsets,
      host: profile,
      readHostStatus: () => status,
      readClientIdentity: () =>
        client.getAuthenticatedDeviceKeyId?.() ?? clientIdForStoredToken(token),
      readStorage: () => ({ storage, storageOversize: [] }),
      onStorageWrite: (name, raw) => {
        if (isHostWorkspaceStorageKey(name, id)) {
          if (raw === null) {
            workspaceStorage.delete(name)
          } else {
            workspaceStorage.set(name, raw)
          }
          return
        }
        const normalize = pagePreferences.get(name)
        const value = normalize ? normalize(raw) : raw
        if (normalize) {
          if (raw !== null && value === null) {
            return
          }
          writeMirroredStorage(name, value)
        }
        if (isTabletLayout && value === null && name === chatTextKey) {
          storage[name] = tabletChatText
        } else if (value === null) {
          delete storage[name]
        } else {
          storage[name] = value
        }
      },
      post: async (json) => shell.post(key, json),
      onNavigate: (href) => {
        if (covered || signal.aborted) {
          return
        }
        if (href === '/') {
          return leave()
        }
        const target = workspaceHostRoute(href, id)
        if (!target) {
          return shell.unsupported()
        }
        // In split view the page may pop its session when it hands the editor to the shell.
        editReturn = target.edit ? detail : null
        openHostRoute(
          { ...target, editReturn },
          temporary && {
            profile,
            client,
            logs,
            version: status.appVersion,
            workspaceStorage,
            confirmLeave,
            pairing: temporary
          }
        )
      },
      onNavigateBack: () => {
        if (!covered) {
          leave()
        }
        return 'popped'
      },
      serveNativeVerb: device.serve,
      onExternalLink: (url) => {
        if (isFocused()) {
          void shell.link(key, url)
        }
      },
      onHaptic: triggerSelection,
      onPageReady: noop,
      onPagePainted: () => {
        if (timer === undefined || signal.aborted) {
          return
        }
        clearTimeout(timer)
        timer = undefined
        shell.painted(key)
        if (!fresh) {
          recordHostOpened(id)
        }
      },
      onPageBackClaim: noop,
      onPageLocation: (href) => {
        viewedSession = sessionOfPageLocation(href)
        updateViewing()
        detail =
          pageRouteWorkspace(href.split('?')[0])?.hostId === id
            ? shellScreenRoute({ pathname: hostPath, params: { [BRIDGE_OPEN_ROUTE_PARAM]: href } })
            : null
      },
      onRouteParamClear: (param, value) => {
        if (param === BRIDGE_OPEN_ROUTE_PARAM && screen.params?.[param] === value) {
          const params = { ...screen.params }
          delete params[param]
          publishRoute({ pathname: screen.pathname, params })
        }
      },
      onPageFault: failed,
      onRouteRefused: failed
    })
    subscription = listen((event) => {
      if (event.key !== key || signal.aborted) {
        return
      }
      if (event.type === 'dismissAlert' && visibleNotice && isFocused()) {
        dismissInAppAlerts((alert) => alert === visibleNotice)
      }
      if (event.type === 'message') {
        host.receive(event.json)
      }
      if (event.type === 'navigation' && isFocused()) {
        const target = cancelledShellNavigationTarget(event.json)
        if (target) {
          void shell.link(key, target)
        }
      }
      if (event.type === 'back' && !covered && !host.sendBack()) {
        leave()
      }
      if (event.type === 'fault') {
        failed()
      }
    })
    timer = setTimeout(failed, 30000)
    shell.open(key, JSON.stringify(Object.fromEntries(files)))
    stopNotices = subscribeInAppAlerts(updateNotice)
    updateNotice()
    let round = 0
    function publishPresence(active) {
      updateViewing()
      updateNotice()
      if (!active) {
        device.pause()
      }
      if (active && fresh) {
        client.notifyForeground('app-resume')
      }
      host.sendAppFrame(active ? { type: 'appResumed', round: ++round } : { type: 'appInactive' })
    }
    return {
      updatePresentation(next) {
        updateNotice()
        host.publishSafeAreaInsets(next.safeAreaInsets)
        host.publishColorScheme(next.colorScheme)
        host.publishUiLocale(next.uiLocale)
      },
      cover(next) {
        if (covered === next) {
          return
        }
        covered = next
        shell.cover(key, covered)
        if (foreground) {
          publishPresence(!covered)
        }
        if (!covered && editReturn && !detail && screen.pathname === hostPath) {
          publishRoute(editReturn)
        }
        if (!covered) {
          editReturn = null
        }
      },
      presence(active) {
        if (foreground === active) {
          return
        }
        foreground = active
        if (!covered) {
          publishPresence(active)
        }
      }
    }
  } catch (error) {
    signal.removeEventListener('abort', close)
    close()
    throw error
  }
}
