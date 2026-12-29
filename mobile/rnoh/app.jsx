import './intl'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  AppState,
  DeviceEventEmitter,
  Keyboard,
  StatusBar,
  TurboModuleRegistry,
  View
} from 'react-native'
import { QueryClientProvider } from '@tanstack/react-query'
import { MobileHomeScreen } from '../src/home/MobileHomeScreen'
import { HOME_TAB_ORDER_KEY, seedHomeTabOrder } from '../src/home/tabs/home-tab-order'
import preferences from './platform/preferences'
import EditHostScreen from '../app/h/[hostId]/edit'
import ConnectionLogScreen from '../app/connection-log'
import AppearanceSettingsScreen from '../app/appearance-settings'
import { SideSafeArea } from '../src/layout/side-safe-area'
import { NewWorkspaceHostPicker } from '../src/new-workspace/NewWorkspaceHostPicker'
import { readOfferedHostIds } from '../src/new-workspace/new-workspace-overlay-route'
import { takePastedPairingCode } from '../src/pairing/pasted-pairing-code'
import { useBackClaim } from '../src/navigation/use-back-claim'
import { decideLaunchPlace } from '../src/navigation/restore/launch-place-session'
import { RpcClientProvider, useRpcClientContext } from '../src/transport/connection/client-context'
import { useHostClient } from '../src/transport/connection/host-client-hooks'
import { clearMobileDeviceKeyBearerFallback } from '../src/transport/encryption/mobile-device-key-auth-session'
import { followDeviceUiLocale, startMobileUiLanguage } from '../src/i18n/ui-language-preference'
import { getMobileUiLocale, translate } from '../src/i18n/mobile-i18n'
import { useMobileTranslation, useMobileUiLocale } from '../src/i18n/use-mobile-translation'
import { startMobileAppearance } from '../src/theme/mobile-appearance'
import { useMobileColorScheme } from '../src/theme/use-mobile-color-scheme'
import { paletteForScheme } from '../src/theme/mobile-theme'
import { InAppNotificationBanner } from '../src/notifications/foreground-delivery/InAppNotificationBanner'
import { MobileStateView } from '../src/components/feedback/MobileStateView'
import { NativeScreenErrorBoundary } from '../src/components/feedback/NativeScreenRecovery'
import { HostProtocolGate } from '../src/components/host-connection/HostProtocolGate'
import { deriveHostCacheKey } from '../src/mobile-web-shell/generations/host-cache-key'
import { SafeAreaProvider } from './platform/safe-area'
import { queryClient } from './platform/connection'
import { homeRoute, RouteContext, RouterContext } from './platform/navigation'
import { loadHosts, rememberComputer } from './computers'
import { ConnectionError, openSession } from './session'
import { HarmonySettings, PairComputer, TemporaryConnectionLog, temporaryEditNote } from './screens'

const safeArea = TurboModuleRegistry.getEnforcing('SafeAreaTurboModule')
const defaultHome = { key: '/', pathname: '/', params: {} }
const isWorkspace = (route) =>
  route && !route.edit && (route.pathname.startsWith('/h/') || route.pathname === '/connect')

export function App() {
  const scheme = useMobileColorScheme()
  const uiLocale = useMobileUiLocale()
  const [insets, setInsets] = useState(() => safeArea.getInitialInsets())
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    const changes = DeviceEventEmitter.addListener('SAFE_AREA_INSETS_CHANGE', setInsets)
    const language = DeviceEventEmitter.addListener(
      'i18nManagerLanguageChanged',
      ({ localeIdentifier }) => {
        if (localeIdentifier) {
          void followDeviceUiLocale([localeIdentifier])
        }
      }
    )
    return () => {
      changes.remove()
      language.remove()
    }
  }, [])
  useLayoutEffect(() => {
    StatusBar.setBarStyle(scheme === 'dark' ? 'light-content' : 'dark-content')
  }, [scheme])
  useEffect(() => {
    // Harmony starts on Feed without Expo Router's launch restoration.
    decideLaunchPlace(null)
    const tabOrder = preferences.getItem(HOME_TAB_ORDER_KEY).catch(() => null)
    seedHomeTabOrder(tabOrder)
    void Promise.all([startMobileUiLanguage(), startMobileAppearance(), tabOrder]).finally(() =>
      setReady(true)
    )
  }, [])
  const presentation = useMemo(
    () => ({ colorScheme: scheme, safeAreaInsets: insets, uiLocale }),
    [scheme, insets, uiLocale]
  )
  return (
    <View style={{ flex: 1, backgroundColor: paletteForScheme(scheme).groupedPage }}>
      <SafeAreaProvider insets={insets}>
        <SideSafeArea>
          <QueryClientProvider client={queryClient}>
            <RpcClientProvider>
              {ready && <Screens presentation={presentation} />}
            </RpcClientProvider>
          </QueryClientProvider>
        </SideSafeArea>
      </SafeAreaProvider>
    </View>
  )
}

function Screens({ presentation }) {
  const [screen, setScreen] = useState(defaultHome)
  const dismiss = useCallback((count = 1) => {
    setScreen((current) => {
      let next = current
      for (let i = 0; i < count && next !== defaultHome; i++) {
        next = next.previous ?? defaultHome
      }
      return next
    })
  }, [])
  const back = useCallback(() => dismiss(), [dismiss])
  const dismissTo = useCallback(() => setScreen(defaultHome), [])
  const openHostRoute = useCallback((source, route, temporary) => {
    Keyboard.dismiss()
    setScreen((current) =>
      current === source ? { ...route, temporary, previous: source } : current
    )
  }, [])
  const push = useCallback((href) => {
    Keyboard.dismiss()
    const route = homeRoute(href)
    if (!route) {
      Alert.alert(
        translate(
          'webShell.shellStateScreen.documentLoadFailedDetail',
          'The page could not be loaded.'
        )
      )
      return
    }
    if (route.pathname === '/pair-scan') {
      setScreen({ ...route, code: takePastedPairingCode() })
      return
    }
    if (route.pathname === '/new-workspace') {
      const ids = readOfferedHostIds(route.params.hostIds)
      if (ids.length === 1) {
        setScreen({ pathname: '/h/' + ids[0] + '/new-workspace', params: {} })
        return
      }
    }
    const edit = /^\/h\/([^/]+)\/edit$/.exec(route.pathname)
    if (edit) {
      setScreen({ ...route, params: { ...route.params, hostId: edit[1] }, edit: true })
      return
    }
    setScreen((current) =>
      current.pathname === '/settings' ? { ...route, previous: current } : route
    )
  }, [])
  let index = 0
  for (let route = screen; route && route.pathname !== '/'; route = route.previous) {
    index++
  }
  const router = useMemo(
    () => ({
      push,
      replace: push,
      back,
      goBack: back,
      dismiss,
      dismissTo,
      getState: () => ({ index })
    }),
    [push, back, dismiss, dismissTo, index]
  )
  const { pathname, params } = screen
  const workspace = isWorkspace(screen)
    ? screen
    : isWorkspace(screen.previous)
      ? screen.previous
      : null
  function reopenAfterEdit(edit) {
    if (screen.temporary) {
      const { pairing } = screen.temporary
      setScreen({
        pathname: '/connect',
        params: {},
        editReturn: screen.editReturn,
        workspaceStorage: screen.temporary.workspaceStorage,
        resume: { ...pairing, offer: { ...pairing.offer, ...edit } }
      })
    } else {
      // Re-read the saved host without replaying the workspace's original one-shot open request.
      setScreen(screen.editReturn ?? { pathname: '/h/' + params.hostId, params: {} })
    }
  }
  const home = pathname === '/'
  const picking = pathname === '/new-workspace'
  const currentRoute = useMemo(
    () => ({ key: pathname, focused: true, pathname, params }),
    [pathname, params]
  )
  const feedRoute = useMemo(() => ({ ...defaultHome, focused: home }), [home])
  useBackClaim(
    home
      ? null
      : () => {
          back()
          return true
        }
  )
  return (
    <RouterContext value={router}>
      <RouteContext value={currentRoute}>
        <NativeScreenErrorBoundary>
          <RouteContext value={feedRoute}>
            <View style={{ flex: 1, display: home || picking ? 'flex' : 'none' }}>
              <MobileHomeScreen />
            </View>
          </RouteContext>
          {pathname === '/settings' && <HarmonySettings />}
          {pathname === '/appearance-settings' && <AppearanceSettingsScreen />}
          {screen.edit &&
            (screen.temporary ? (
              <EditHostScreen
                temporary={{
                  host: screen.temporary.profile,
                  note: temporaryEditNote(presentation.uiLocale),
                  save: reopenAfterEdit
                }}
              />
            ) : (
              <HostProtocolGate hostId={params.hostId}>
                <EditHostScreen onSaved={workspace ? reopenAfterEdit : undefined} />
              </HostProtocolGate>
            ))}
          {pathname === '/connection-log' &&
            (screen.temporary ? (
              <TemporaryConnectionLog session={screen.temporary} />
            ) : (
              <ConnectionLogScreen />
            ))}
          {(pathname === '/pair-scan' || pathname === '/pair-confirm') && (
            <PairComputer
              code={screen.code}
              server={params.server}
              onBack={back}
              onConnect={(offer, remember) => {
                const connect = () =>
                  setScreen({ pathname: '/connect', params: {}, offer, remember })
                if (screen.temporary) {
                  screen.temporary.confirmLeave(connect)
                } else {
                  connect()
                }
              }}
            />
          )}
          {picking && (
            <NewWorkspaceHostPicker
              hostIds={readOfferedHostIds(params.hostIds)}
              onPick={(id) => push('/h/' + id + '/new-workspace')}
            />
          )}
          {workspace && (
            <Workspace
              screen={workspace}
              covered={workspace !== screen}
              presentation={presentation}
              back={dismissTo}
              openHostRoute={openHostRoute}
            />
          )}
          <InAppNotificationBanner />
        </NativeScreenErrorBoundary>
      </RouteContext>
    </RouterContext>
  )
}

function Workspace({ screen, covered, presentation, back, openHostRoute }) {
  const t = useMobileTranslation()
  const [progress, report] = useState(() => t('app.pairConfirm.connecting', 'Connecting…'))
  const [error, setError] = useState('')
  const id = screen.pathname === '/connect' ? undefined : screen.pathname.split('/')[2]
  const { client, state } = useHostClient(id)
  const rpc = useRpcClientContext()
  const workspaceStorage = useMemo(() => screen.workspaceStorage ?? new Map(), [screen])
  const latest = useRef(presentation)
  const workspace = useRef(null)
  const coveredRef = useRef(covered)
  useLayoutEffect(() => {
    coveredRef.current = covered
    if (workspace.current?.screen === screen) {
      workspace.current.cover(covered)
    }
  }, [covered, screen])
  useLayoutEffect(() => {
    latest.current = presentation
    workspace.current?.updatePresentation(presentation)
  }, [presentation])
  useEffect(() => {
    if (id && !client) {
      return undefined
    }
    const controller = new AbortController()
    const { signal } = controller
    let appState
    function dispose() {
      controller.abort()
      appState?.remove()
      workspace.current = null
    }
    function exit(message) {
      if (signal.aborted) {
        return
      }
      dispose()
      if (message) {
        setError(message)
      } else {
        back()
      }
    }
    async function remember(item) {
      try {
        if (await rememberComputer(item)) {
          const hostId = deriveHostCacheKey(item.offer.publicKeyB64)
          clearMobileDeviceKeyBearerFallback(hostId)
          rpc.refreshHostClient(hostId)
          return true
        }
        Alert.alert(
          translate('host.edit.couldNotSave', 'Couldn’t save this computer.'),
          getMobileUiLocale().startsWith('zh')
            ? '最多保存 8 台电脑。此次连接仍可使用。'
            : 'You can save up to 8 computers. This connection will stay open.'
        )
      } catch {
        Alert.alert(
          translate('host.edit.couldNotSave', 'Couldn’t save this computer.'),
          getMobileUiLocale().startsWith('zh')
            ? '无法写入系统安全存储。此次连接仍可使用。'
            : 'Secure storage is unavailable. This connection will stay open.'
        )
      }
    }
    async function open() {
      const offer =
        screen.resume?.offer ?? screen.offer ?? (await loadHosts()).find((host) => host.id === id)
      if (signal.aborted) {
        return
      }
      if (!offer) {
        throw new ConnectionError(
          translate(
            'webShell.shellStateScreen.hostProfileUnreadable',
            'Could not read this host on your device. Try again.'
          )
        )
      }
      const session = await openSession({
        offer,
        resume: screen.resume,
        sharedClient: client,
        route: id ? { pathname: screen.pathname, params: screen.params } : screen.editReturn,
        workspaceStorage,
        readPresentation: () => latest.current,
        signal,
        report: (message) => {
          if (!signal.aborted) {
            report(message)
          }
        },
        exit,
        openHostRoute: (route, temporary) => openHostRoute(screen, route, temporary),
        listen: (handler) => DeviceEventEmitter.addListener('orcaShell', handler),
        remember: screen.remember ? remember : undefined
      })
      if (!session || signal.aborted) {
        return
      }
      workspace.current = { ...session, screen }
      session.cover(coveredRef.current)
      appState = AppState.addEventListener('change', (value) => {
        session.presence(value === 'active')
      })
    }
    void open().catch((reason) =>
      exit(
        reason instanceof ConnectionError
          ? reason.message
          : translate('common.loadError.unreachable', "Couldn't reach the desktop. Try again.")
      )
    )
    return dispose
  }, [screen, id, client, back, rpc, openHostRoute, workspaceStorage])
  if (covered) {
    return null
  }
  const message =
    error ||
    (id && !client && state === 'disconnected'
      ? t('common.loadError.unreachable', "Couldn't reach the desktop. Try again.")
      : '')
  return (
    <MobileStateView
      loading={!message}
      title={message || progress}
      action={{
        label: message ? t('common.back', 'Back') : t('common.cancel', 'Cancel'),
        onPress: back
      }}
    />
  )
}
