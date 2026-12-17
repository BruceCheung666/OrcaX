import { Dimensions, Platform } from 'react-native'
import { getResponsiveLayoutMetrics } from '../src/layout/responsive-layout-metrics'
import { readvertiseOnPageChange } from '../src/transport/connection/mobile-runtime-capability-negotiation'
import { exchangePairingTicket } from '../src/pairing/pairing-ticket-exchange'
import {
  finalizeMobilePairingCredential,
  registerFreshMobileDeviceKey
} from '../src/pairing/mobile-device-key-registration'
import { prepareMobileDeviceKeyAuthSession } from '../src/transport/encryption/mobile-device-key-auth-session'
import { connect } from '../src/transport/rpc/direct-rpc-connect'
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
import { isHostWorkspaceStorageKey } from '../src/mobile-web-shell/page-storage/page-storage-keys'
import {
  clientIdForStoredToken,
  migratedDeviceTokenFor
} from '../src/host-credentials/mobile-device-key'
import { matchesRoutePattern } from '../src/mobile-web-shell/routing/page-route-policy'
import { writeMirroredStorage } from '../src/storage/mirrored-storage-keys'
import { translate } from '../src/i18n/mobile-i18n'
import preferences, { chatTextKey, pagePreferences } from './platform/preferences'
import { triggerSelection } from './platform/services'
import { recordHostOpened } from './computers'
import { shell, getRandomValues } from './crypto'

export class ConnectionError extends Error {}

const noop = () => {}
// The page multiplies 17px chat prose by size / 14. Keep the phone scale on Harmony tablets.
const tabletChatText = JSON.stringify({ size: 14, lineSpacing: 'default', v: 2 })
const grants = [
  'navigate',
  'haptics',
  'storage',
  'native.storage.read',
  'native.clipboard.write',
  'externalLink'
]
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
  sharedClient,
  route,
  readPresentation,
  signal,
  report,
  exit,
  listen,
  remember
}) {
  const fresh = !sharedClient
  const id = deriveHostCacheKey(offer.publicKeyB64)
  const screen = route ?? { pathname: '/h/' + id, params: {} }
  if (screen.pathname.split('/')[2] !== id) {
    throw new ConnectionError(
      translate(
        'webShell.shellStateScreen.documentLoadFailedDetail',
        'The page could not be loaded.'
      )
    )
  }
  const key = sessionId()
  let client, host, timer, subscription, unwatch, unsubscribe
  const close = () => {
    clearTimeout(timer)
    subscription?.remove()
    unwatch?.()
    unsubscribe?.()
    host?.dispose()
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
    client =
      sharedClient ??
      connect(offer.endpoint, token, offer.publicKeyB64, {
        hostId: id,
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
    let status = await authenticate(offer.deviceToken)
    let token = offer.deviceToken
    if (fresh && !signal.aborted) {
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
      if (remember && !signal.aborted) {
        await remember({
          name: status.machineName || 'OrcaX',
          offer: { v, endpoint, publicKeyB64, scope: 'mobile', deviceToken: token },
          registeredKey
        })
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
    if (!manifest.routes.some((entry) => matchesRoutePattern(screen.pathname, entry.pathname))) {
      throw new ConnectionError(
        translate(
          'host.edit.updateStepsDesktop',
          'On the computer, open Orca and check for updates.'
        )
      )
    }
    if (fresh) {
      unwatch = readvertiseOnPageChange(id, client)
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
    host = createBridgeHost({
      client,
      sessionId: key,
      buildId: manifest.buildId,
      sessionEstablished: false,
      route: screen,
      pageRoutes: manifest.routes.map((r) => r.pathname),
      pageRouteGrants: manifest.routes.map(
        ({ pathname, grants: required, optionalGrants = [] }) => ({
          pathname,
          grants: grants.filter((g) => required.includes(g) || optionalGrants.includes(g))
        })
      ),
      routeGrants: grants,
      ownsHostArea: true,
      uiLocale,
      colorScheme,
      safeAreaInsets,
      host: {
        id,
        name: status.machineName || 'OrcaX',
        endpoint: offer.endpoint,
        lastConnected: Date.now()
      },
      readHostStatus: () => status,
      readClientIdentity: () =>
        client.getAuthenticatedDeviceKeyId?.() ?? clientIdForStoredToken(token),
      readStorage: () => ({ storage, storageOversize: [] }),
      onStorageWrite: (name, raw) => {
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
      // The workspace header dismisses to Home ("/") even when the page has its own history.
      onNavigate: (href) => (href === '/' ? exit() : shell.unsupported()),
      onNavigateBack: () => {
        exit()
        return 'popped'
      },
      serveNativeVerb: async (verb, params) => {
        if (verb === 'native.storage.read' && isHostWorkspaceStorageKey(params.key, id)) {
          return { value: storage[params.key] ?? null }
        }
        if (verb === 'native.clipboard.write' && params.mime === 'text') {
          await shell.copy(params.value)
          return { written: true }
        }
        throw new Error('Unsupported capability')
      },
      onExternalLink: (url) => shell.link(url),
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
      onPageLocation: noop,
      onRouteParamClear: noop,
      onPageFault: failed,
      onRouteRefused: failed
    })
    subscription = listen((event) => {
      if (event.key !== key || signal.aborted) {
        return
      }
      if (event.type === 'message') {
        host.receive(event.json)
      }
      if (event.type === 'back' && !host.sendBack()) {
        exit()
      }
      if (event.type === 'fault') {
        failed()
      }
    })
    timer = setTimeout(failed, 30000)
    shell.open(key, JSON.stringify(Object.fromEntries(files)))
    let round = 0
    return {
      updatePresentation(next) {
        host.publishSafeAreaInsets(next.safeAreaInsets)
        host.publishColorScheme(next.colorScheme)
        host.publishUiLocale(next.uiLocale)
      },
      presence(active) {
        if (active && fresh) {
          client.notifyForeground('app-resume')
        }
        host.sendAppFrame(active ? { type: 'appResumed', round: ++round } : { type: 'appInactive' })
      }
    }
  } catch (error) {
    signal.removeEventListener('abort', close)
    close()
    throw error
  }
}
