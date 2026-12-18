import { refreshLinearLoginsIfPresent } from './connector-linear-refresh'
import { botAccessHost } from '../bots/bot-access-host'
import { botAccessSeenFile, createBotAccessRequestWatch } from '../bots/bot-access-request-watch'
import { runtimeBotOwnerNotice } from '../bots/bot-could-not-finish'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { Store } from '../persistence/loading-store/store'
import { runtimeConversationHost } from '../external-conversations/external-conversation-runtime-host'
import { imessageConnectorOn } from '../imessage/imessage-switch'
import { installTelegramHost } from '../telegram/telegram-host-install'
import { installLarkHost } from '../lark/lark-host-install'

const LINEAR_LOGIN_REFRESH_DELAY_MS = 30_000

export type ConnectorHostOptions = {
  runtime: OrcaRuntimeService
  store: Store
  userDataPath: string
  kind: 'desktop' | 'serve'
  isFenced: () => boolean
}

export type ConnectorHost = {
  refreshLinearLogins: () => void
  stop: () => void
}

/** Only local services with their own user-supplied credentials run on this host. */
export function installConnectorHost({
  runtime,
  store,
  userDataPath,
  kind,
  isFenced
}: ConnectorHostOptions): ConnectorHost {
  const stops: (() => void)[] = []
  stops.push(
    store.onSettingsChanged((updates) => {
      if (updates.botsEnabled !== undefined) {
        runtime.notifyBotsChanged({ kinds: ['settings'] })
      }
    })
  )
  const accessWatch = createBotAccessRequestWatch({
    ...botAccessHost(runtime),
    botsEnabled: () => runtime.bots.enabled(),
    notify: runtimeBotOwnerNotice(runtime).notify,
    changed: () => runtime.notifyBotAccessRequestsChanged(),
    seen: botAccessSeenFile(userDataPath),
    now: () => Date.now()
  })
  runtime.botAccessWatch = accessWatch
  stops.push(accessWatch.start())
  if (imessageConnectorOn()) {
    let stopped = false
    void import('../imessage/imessage-host')
      .then(({ installIMessageHost }) => {
        if (!stopped && !isFenced() && imessageConnectorOn()) {
          runtime.imessageHost = installIMessageHost({
            runtime,
            store,
            userDataPath,
            isFenced,
            kind
          })
        }
      })
      .catch(() => {})
    stops.push(() => {
      stopped = true
      runtime.imessageHost?.stop()
      runtime.imessageHost = null
    })
  }
  const telegramInstall = installTelegramHost({
    deps: {
      userDataPath,
      getBots: () => store.getBots(),
      seam: () => runtime.getExternalConversationSeam(),
      host: () => runtimeConversationHost(runtime),
      updateBot: (id, updater) => runtime.bots.update(id, updater),
      onStateChanged: () => runtime.notifyBotsChanged({ kinds: ['settings'] })
    },
    onInstance: (service) => {
      runtime.telegramHost = service
    }
  })
  runtime.telegramHostLifecycle = telegramInstall
  stops.push(() => {
    runtime.telegramHostLifecycle = null
    telegramInstall.stop()
  })
  const larkInstall = installLarkHost({
    deps: {
      userDataPath,
      getBots: () => store.getBots(),
      seam: () => runtime.getExternalConversationSeam(),
      host: () => runtimeConversationHost(runtime),
      onStateChanged: () => runtime.notifyBotsChanged({ kinds: ['settings'] }),
      onOwnerPaired: async (botId, appId, ownerOpenId, metadata) => {
        await runtime.bots
          .update(botId, (saved) => ({
            larkApps: (saved.larkApps ?? []).map((entry) =>
              entry.appId === appId
                ? {
                    ...entry,
                    ownerOpenId,
                    ...(metadata?.botName ? { botName: metadata.botName } : {})
                  }
                : entry
            )
          }))
          .catch(() => undefined)
      }
    },
    onInstance: (service) => {
      runtime.larkHost = service
    }
  })
  runtime.larkHostLifecycle = larkInstall
  stops.push(() => {
    runtime.larkHostLifecycle = null
    larkInstall.stop()
  })
  // Connect Linear's login lasts a day: refresh it after startup's rush, and on wake where the host says.
  // Skip importing the Linear OAuth stack when no Linear workspace/token file exists on disk.
  let stopped = false
  const isLinearRefreshActive = () => !stopped && !isFenced()
  const refreshLinearLogins = () => {
    void refreshLinearLoginsIfPresent(isLinearRefreshActive).catch((error: unknown) =>
      console.warn('[linear] login refresh failed', error)
    )
  }
  const linearRefreshTimer = setTimeout(refreshLinearLogins, LINEAR_LOGIN_REFRESH_DELAY_MS)
  linearRefreshTimer.unref?.()
  stops.push(() => clearTimeout(linearRefreshTimer))
  return {
    refreshLinearLogins,
    stop: () => {
      stopped = true
      stops.splice(0).forEach((stop) => stop())
    }
  }
}
