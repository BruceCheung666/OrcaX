import { createContext, useCallback, useContext, useEffect } from 'react'
import { sliceAtCodeUnitLimit } from '../../../src/shared/text/surrogate-safe-text-slice'
import { hostStackRouteHref } from '../../src/navigation/host-stack-navigation'
import { shellScreenRoute } from '../../src/mobile-web-shell/routing/shell-screen-route'

export const RouterContext = createContext(null)
export const RouteContext = createContext(null)
export const useRouter = () => useContext(RouterContext)
export const useNavigation = useRouter
export const useRoute = () => useContext(RouteContext)
export const useIsFocused = () => useRoute().focused
export const useGlobalSearchParams = () => useRoute().params
export const useLocalSearchParams = useGlobalSearchParams
export const usePathname = () => useRoute().pathname
export const useSegments = () =>
  usePathname()
    .replace(/^\/h\/[^/]+/, '/h/[hostId]')
    .split('/')
    .slice(1)

export function useFocusEffect(effect) {
  const focused = useIsFocused()
  useEffect(() => (focused ? effect() : undefined), [focused, effect])
}

export function useOpenHostStackRoute() {
  const router = useRouter()
  return useCallback(
    (hostId, target) => {
      if (hostId === target.params.hostId) {
        router.push(hostStackRouteHref(target))
      }
    },
    [router]
  )
}

// Turn Expo's template href into the concrete, host-scoped route consumed by BridgeHost.
export function homeRoute(href) {
  const source = typeof href === 'string' ? { pathname: href } : href
  const params = { ...source.params }
  const [path, search] = source.pathname.split('?')
  for (const [key, value] of new URLSearchParams(search)) {
    params[key] = value
  }
  const pathname = path.replace(/\[([^/\]]+)\]/g, (_, key) => {
    const value = params[key]
    delete params[key]
    return typeof value === 'string' ? encodeURIComponent(value) : ''
  })
  return shellScreenRoute({ pathname, params })
}

// A desktop page can only open native controls for its own pairing.
export function workspaceHostRoute(href, hostId) {
  if (href === '/pair-scan') {
    return { pathname: '/pair-scan', params: {}, code: null }
  }
  if (typeof href === 'string' && href.startsWith('/pair-confirm?')) {
    const match = /^\/pair-confirm\?code=([^&#]+)(?:&server=([^&#]*))?$/.exec(href)
    if (!match) {
      return null
    }
    try {
      const code = decodeURIComponent(match[1])
      const server = sliceAtCodeUnitLimit(decodeURIComponent(match[2] ?? '').trim(), 80)
      return { pathname: '/pair-confirm', params: { server }, code }
    } catch {
      return null
    }
  }
  if (href === '/connection-log' || href === '/connection-log?hostId=' + hostId) {
    return { pathname: '/connection-log', params: { hostId } }
  }
  const edit = '/h/' + hostId + '/edit'
  if (href === edit || href === edit + '?update=orca') {
    return {
      pathname: edit,
      params: { hostId, ...(href === edit ? {} : { update: 'orca' }) },
      edit: true
    }
  }
  return null
}
