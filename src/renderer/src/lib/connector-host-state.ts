import { useEffect, useSyncExternalStore } from 'react'
import { useAppStore } from '@/store'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { onBotsChanged } from './bots-changed-window-event'
function hostConnectorProfile(hostId: ExecutionHostId): string | null {
  return hostId === LOCAL_EXECUTION_HOST_ID ? useAppStore.getState().activeOrcaProfileId : hostId
}

type Host<View> = {
  view: View
  latestRequest: number
  inFlight: { asked: Promise<View>; profile: string | null } | null
}

export function createConnectorHostState<View>({
  loading,
  ask,
  followBotsSettings
}: {
  /** Before any answer, and after this window's local profile changes. */
  loading: View
  /** One read of the host's state; never rejects. */
  ask: (hostId: ExecutionHostId) => Promise<View>
  /** Re-read when the host broadcasts a bot settings change while this returns true. */
  followBotsSettings?: (view: View) => boolean
}) {
  const hosts = new Map<ExecutionHostId, Host<View>>()
  const listeners = new Set<() => void>()
  const following = new Map<ExecutionHostId, { count: number; stop: () => void }>()

  const hostOf = (hostId: ExecutionHostId): Host<View> => {
    let host = hosts.get(hostId)
    if (!host) {
      host = {
        view: loading,
        latestRequest: 0,
        inFlight: null
      }
      hosts.set(hostId, host)
    }
    return host
  }
  const notify = (): void => listeners.forEach((listener) => listener())

  const read = (hostId: ExecutionHostId): View => hosts.get(hostId)?.view ?? loading

  const askNow = async (hostId: ExecutionHostId): Promise<View> => {
    watchLocalProfile()
    const host = hostOf(hostId)
    const request = ++host.latestRequest
    const next = await ask(hostId)
    if (request === host.latestRequest) {
      host.view = next
      notify()
    }
    return host.view
  }

  const refresh = (hostId: ExecutionHostId): Promise<View> => {
    const host = hostOf(hostId)
    const asked = askNow(hostId)
    const current = { asked, profile: hostConnectorProfile(hostId) }
    host.inFlight = current
    void asked.finally(() => {
      if (host.inFlight === current) {
        host.inFlight = null
      }
    })
    return asked
  }

  const readOnShow = (hostId: ExecutionHostId): Promise<View> => {
    const { inFlight } = hostOf(hostId)
    return inFlight?.profile === hostConnectorProfile(hostId) ? inFlight.asked : refresh(hostId)
  }

  const subscribe = (listener: () => void): (() => void) => {
    watchLocalProfile()
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  let watching = false
  let shownProfile: string | null = null
  // Another local profile's state must never show as this window's own host's: it reads as loading and
  // is asked again at once. Starts on first use, not import: importers may mock the store.
  function watchLocalProfile(): void {
    if (watching) {
      return
    }
    watching = true
    shownProfile = hostConnectorProfile(LOCAL_EXECUTION_HOST_ID)
    useAppStore.subscribe(() => {
      const profile = hostConnectorProfile(LOCAL_EXECUTION_HOST_ID)
      if (profile === shownProfile) {
        return
      }
      shownProfile = profile
      const host = hosts.get(LOCAL_EXECUTION_HOST_ID)
      if (!host) {
        return
      }
      host.latestRequest++
      host.inFlight = null
      host.view = loading
      notify()
      if (listeners.size > 0) {
        void refresh(LOCAL_EXECUTION_HOST_ID)
      }
    })
  }

  function followHost(hostId: ExecutionHostId): () => void {
    const entry = following.get(hostId) ?? {
      count: 0,
      stop: onBotsChanged(
        () => {
          if (followBotsSettings?.(read(hostId))) {
            void refresh(hostId)
          }
        },
        hostId,
        { kinds: ['settings'] }
      )
    }
    entry.count += 1
    following.set(hostId, entry)
    return () => {
      entry.count -= 1
      if (entry.count === 0) {
        entry.stop()
        following.delete(hostId)
      }
    }
  }

  return {
    read,
    refresh,
    subscribe,
    /** The host's state, read fresh when shown; `shown` false only subscribes. */
    useView: (hostId: ExecutionHostId, shown = true): View => {
      const current = useSyncExternalStore(subscribe, () => read(hostId))
      useEffect(() => {
        if (shown) {
          void readOnShow(hostId)
        }
      }, [hostId, shown])
      useEffect(
        () => (shown && followBotsSettings ? followHost(hostId) : undefined),
        [hostId, shown]
      )
      return current
    }
  }
}
