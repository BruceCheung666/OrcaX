import { useSyncExternalStore } from 'react'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { translateLocalExecutionHostLabel } from '@/runtime/hosts/display/execution-host-label'
import { useTranslate } from '@/i18n/use-translate'
import { useRuntimeStatusByEnvironmentId } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { useAppStore } from '@/store'
import {
  readBotHostIds,
  readUpdateNeededBotHosts,
  subscribeToBotChanges
} from '@/lib/bot-catalog-snapshot'
import { recomputeOn } from '@/lib/recompute-on'
import { isBotHostDown } from '@/lib/bot-host-views'
import { botHostHas } from '@/lib/bot-host-status'
import { BOTS_CONNECTORS_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import {
  getLocalExecutionHostLabel,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  relayedWslHostsSnapshot,
  subscribeRelayedWslHosts
} from '../../../../../shared/remote-runtime/relay/relayed-wsl-hosts'
import { sharedBotHostOf } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'

/** A computer of this account with its own group: not this one, and not a shared agent's host,
 *  which shows only as a row in This computer › Messages from other computers. */
export function isBotSettingsServer(hostId: ExecutionHostId): boolean {
  return hostId !== LOCAL_EXECUTION_HOST_ID && sharedBotHostOf(hostId) === null
}

export type BotSettingsComputer = {
  hostId: ExecutionHostId
  /** The computer's name: this one's local label, or the paired server's name in Settings. */
  name: string
  local: boolean
  /** `update-needed`: its Orca can't list bots, or can't set up their connectors from here. */
  state: 'live' | 'offline' | 'update-needed'
}

/** Every computer with bots here: this one first, then paired servers in sidebar order. */
export function useBotSettingsComputers(): BotSettingsComputer[] {
  const t = useTranslate()
  const listed = useSyncExternalStore(subscribeToBotChanges, readBotHostIds)
  const tooOld = useSyncExternalStore(subscribeToBotChanges, readUpdateNeededBotHosts)
  const relayedWslHosts = useSyncExternalStore(
    subscribeRelayedWslHosts,
    relayedWslHostsSnapshot,
    relayedWslHostsSnapshot
  )
  const runtimeStatusByEnvironmentId = useRuntimeStatusByEnvironmentId()
  const names = useAppStore((state) =>
    recomputeOn([relayedWslHosts], () =>
      [...listed, ...tooOld]
        .map((hostId) => selectExecutionHostDisplayLabel(state, hostId))
        .join('\n')
    )
  ).split('\n')
  const servers = [...listed, ...tooOld].flatMap((hostId, index): BotSettingsComputer[] =>
    !isBotSettingsServer(hostId)
      ? []
      : [
          {
            hostId,
            name: names[index] || hostId,
            local: false,
            state:
              index >= listed.length
                ? 'update-needed'
                : isBotHostDown(hostId)
                  ? 'offline'
                  : !botHostHas(
                        hostId,
                        BOTS_CONNECTORS_RUNTIME_CAPABILITY,
                        runtimeStatusByEnvironmentId
                      )
                    ? 'update-needed'
                    : 'live'
          }
        ]
  )
  return [
    {
      hostId: LOCAL_EXECUTION_HOST_ID,
      name: translateLocalExecutionHostLabel(getLocalExecutionHostLabel(), t),
      local: true,
      state: 'live'
    },
    ...servers
  ]
}
