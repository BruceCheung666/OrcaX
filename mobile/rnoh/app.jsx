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
import EditHostScreen from '../app/h/[hostId]/edit'
import ConnectionLogScreen from '../app/connection-log'
import AppearanceSettingsScreen from '../app/appearance-settings'
import { SideSafeArea } from '../src/layout/side-safe-area'
import { NewWorkspaceHostPicker } from '../src/new-workspace/NewWorkspaceHostPicker'
import { readOfferedHostIds } from '../src/new-workspace/new-workspace-overlay-route'
import { takePastedPairingCode } from '../src/pairing/pasted-pairing-code'
import { useBackClaim } from '../src/navigation/use-back-claim'
import { RpcClientProvider, useRpcClientContext } from '../src/transport/connection/client-context'
import { useHostClient } from '../src/transport/connection/host-client-hooks'
import { clearMobileDeviceKeyBearerFallback } from '../src/transport/encryption/mobile-device-key-auth-session'
import { followDeviceUiLocale, startMobileUiLanguage } from '../src/i18n/ui-language-preference'
import { getMobileUiLocale, translate } from '../src/i18n/mobile-i18n'
import { useMobileTranslation, useMobileUiLocale } from '../src/i18n/use-mobile-translation'
import { startMobileAppearance } from '../src/theme/mobile-appearance'
import { useMobileColorScheme } from '../src/theme/use-mobile-color-scheme'
import { paletteForScheme } from '../src/theme/mobile-theme'
import { MobileStateView } from '../src/components/feedback/MobileStateView'
import { NativeScreenErrorBoundary } from '../src/components/feedback/NativeScreenRecovery'
import { HostProtocolGate } from '../src/components/host-connection/HostProtocolGate'
import { deriveHostCacheKey } from '../src/mobile-web-shell/generations/host-cache-key'
import { SafeAreaProvider } from './platform/safe-area'
import { queryClient } from './platform/connection'
import { homeRoute, RouteContext, RouterContext } from './platform/navigation'
import { loadHosts, rememberComputer } from './computers'
import { ConnectionError, openSession } from './session'
import { HarmonySettings, PairComputer } from './screens'

const safeArea = TurboModuleRegistry.getEnforcing('SafeAreaTurboModule')
const defaultHome = { pathname: '/', params: {} }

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
    void Promise.all([startMobileUiLanguage(), startMobileAppearance()]).finally(() =>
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
  const back = useCallback(() => setScreen((current) => current.previous ?? defaultHome), [])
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
  const router = useMemo(() => ({ push, replace: push, back, dismissTo: back }), [push, back])
  const { pathname, params } = screen
  const home = pathname === '/'
  const picking = pathname === '/new-workspace'
  const currentRoute = useMemo(() => ({ focused: true, pathname, params }), [pathname, params])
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
          {screen.edit && (
            <HostProtocolGate hostId={params.hostId}>
              <EditHostScreen />
            </HostProtocolGate>
          )}
          {pathname === '/connection-log' && <ConnectionLogScreen />}
          {pathname === '/pair-scan' && (
            <PairComputer
              code={screen.code}
              onBack={back}
              onConnect={(offer, remember) =>
                setScreen({ pathname: '/connect', params: {}, offer, remember })
              }
            />
          )}
          {picking && (
            <NewWorkspaceHostPicker
              hostIds={readOfferedHostIds(params.hostIds)}
              onPick={(id) => push('/h/' + id + '/new-workspace')}
            />
          )}
          {!screen.edit && (pathname.startsWith('/h/') || pathname === '/connect') && (
            <Workspace screen={screen} presentation={presentation} back={back} />
          )}
        </NativeScreenErrorBoundary>
      </RouteContext>
    </RouterContext>
  )
}

function Workspace({ screen, presentation, back }) {
  const t = useMobileTranslation()
  const [progress, report] = useState(() => t('app.pairConfirm.connecting', 'Connecting…'))
  const [error, setError] = useState('')
  const id = screen.offer ? undefined : screen.pathname.split('/')[2]
  const { client, state } = useHostClient(id)
  const rpc = useRpcClientContext()
  const latest = useRef(presentation)
  const workspace = useRef(null)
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
        } else {
          Alert.alert(
            translate('host.edit.couldNotSave', 'Couldn’t save this computer.'),
            getMobileUiLocale().startsWith('zh')
              ? '最多保存 8 台电脑。此次连接仍可使用。'
              : 'You can save up to 8 computers. This connection will stay open.'
          )
        }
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
      const offer = screen.offer ?? (await loadHosts()).find((host) => host.id === id)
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
        sharedClient: client,
        route: id ? screen : undefined,
        readPresentation: () => latest.current,
        signal,
        report: (message) => {
          if (!signal.aborted) {
            report(message)
          }
        },
        exit,
        listen: (handler) => DeviceEventEmitter.addListener('orcaShell', handler),
        remember: screen.remember ? remember : undefined
      })
      if (!session || signal.aborted) {
        return
      }
      workspace.current = session
      let foreground = true
      appState = AppState.addEventListener('change', (value) => {
        if (foreground === (value === 'active')) {
          return
        }
        foreground = !foreground
        session.presence(foreground)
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
  }, [screen, id, client, back, rpc])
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
