import { createContext, useCallback, useContext, useEffect } from 'react'
import { hostStackRouteHref } from '../../src/navigation/host-stack-navigation'
import { shellScreenRoute } from '../../src/mobile-web-shell/routing/shell-screen-route'

export const RouterContext = createContext(null)
export const RouteContext = createContext(null)
export const useRouter = () => useContext(RouterContext)
export const useGlobalSearchParams = () => useContext(RouteContext).params
export const useLocalSearchParams = useGlobalSearchParams
export const usePathname = () => useContext(RouteContext).pathname
export const useSegments = () =>
  usePathname()
    .replace(/^\/h\/[^/]+/, '/h/[hostId]')
    .split('/')
    .slice(1)

export function useFocusEffect(effect) {
  const { focused } = useContext(RouteContext)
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
