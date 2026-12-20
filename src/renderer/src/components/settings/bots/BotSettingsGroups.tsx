import React, { useSyncExternalStore } from 'react'
import { ChevronRight, Laptop, Server } from 'lucide-react'
import {
  ACCOUNT_CONNECTORS,
  type BotConnector,
  botsLinkSummary,
  useBotConnectorAvailable
} from '@/components/bots/bot-connectors'
import { ComposioKeyControl } from '@/components/bots/composio/ComposioKeyControl'
import { useComposioEventsHolder } from '@/components/bots/composio/composio-key-client'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { GoogleAccountSettings } from '@/components/bots/google/GoogleAccountSettings'
import { useGoogleHost } from '@/components/bots/google/google-connect-client'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useHostBots } from '@/lib/bot-catalog'
import { useBotHostNeedsBot } from '@/lib/bot-host-page'
import { botHostNeedsBotMessage } from '@/components/bots/bot-host-copy'
import { botHostTarget } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { Bot } from '../../../../../shared/bot-types'
import {
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import {
  relayedWslHostOf,
  subscribeRelayedWslHosts
} from '../../../../../shared/remote-runtime/relay/relayed-wsl-hosts'
import { useSharedBotHosts } from '@/runtime/hosts/shared-bot-hosts/shared-bot-host-catalog'
import { wakeRelayedWslHost } from '@/runtime/hosts/relayed-wsl-hosts/relayed-wsl-host-wake'
import { SettingsSubsectionHeader, SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import type { BotSettingsComputer } from './bot-settings-computers'
import { useServerBotsEnabled } from './use-server-bots-enabled'
import { useBotSettingsServerDetail } from './bot-settings-server-detail'
import { PairedServerAgentAccessSection } from './PairedServerAgentAccessSwitch'
import { PairedHostServerAccessSwitches } from './PairedHostServerAccessSwitches'
import { usePairedServerAgentAccess } from './use-paired-server-agent-access'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { botDestinationLabel } from '@/components/bots/bot-presentation'
import { openBotSettingsPage } from '@/components/bots/bot-settings-open'
import { SettingsInsetRow } from '@/components/bots/settings-view/BotSettingsRows'
import {
  SETTINGS_GROUP_BLOCK_CLASS,
  SETTINGS_GROUP_LIST_CLASS,
  SettingsGroup,
  SettingsGroupInsetList
} from '../section-layout/SettingsGroup'

/** One host or account card: an icon and name over the card, what it is or why it is closed under it. */
function BotHostGroup({
  icon: Icon,
  title,
  detail,
  children
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  detail: string | null
  children?: React.ReactNode
}): React.JSX.Element {
  const heading = (
    <span className="block min-w-0 space-y-1 text-left whitespace-normal wrap-anywhere">
      <span className="flex items-center gap-2 text-settings-heading font-semibold">
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        {title}
      </span>
      {detail ? (
        <span className="block text-settings-detail font-normal text-muted-foreground">
          {detail}
        </span>
      ) : null}
    </span>
  )
  if (!children) {
    return <h3>{heading}</h3>
  }
  return (
    <Collapsible defaultOpen>
      <h3>
        <CollapsibleTrigger variant="row">
          {heading}
          <ChevronRight className="size-4 shrink-0 text-muted-foreground motion-safe:transition-transform group-data-[state=open]:rotate-90" />
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent className="mt-1">
        <SettingsGroup>{children}</SettingsGroup>
      </CollapsibleContent>
    </Collapsible>
  )
}

function connectorSummary(
  id: BotConnector['id'],
  bots: readonly Bot[],
  googleConnected: boolean
): string {
  if (id === 'telegram' || id === 'lark') {
    return botsLinkSummary(bots, id)
  }
  return googleConnected
    ? translate('settings.bots.slackConnected', 'Connected')
    : translate('settings.bots.googleNotConnected', 'Not connected yet')
}

function ComputerConnectors({ computer }: { computer: BotSettingsComputer }): React.JSX.Element {
  const t = useTranslate()
  const bots = useHostBots(computer.hostId)
  const available = useBotConnectorAvailable(computer.hostId)
  const google = useGoogleHost(botHostTarget(computer.hostId))
  const googleConnected = google.status === 'ready' && google.google.accounts.length > 0
  return (
    <section className={SETTINGS_GROUP_BLOCK_CLASS}>
      <SettingsSubsectionHeader
        title={t('settings.bots.connectors', 'Connectors')}
        description={
          computer.local
            ? t('settings.bots.connectorsDescription', 'Where people can reach your bots.')
            : t('settings.bots.connectorsOnHost', 'Where people can reach the bots on {{host}}.', {
                host: computer.name
              })
        }
      />
      <ul className={SETTINGS_GROUP_LIST_CLASS}>
        {ACCOUNT_CONNECTORS.filter(
          (c) => (c.id !== 'telegram' && c.id !== 'lark') || available(c)
        ).map((connector) => (
          <li
            key={connector.id}
            aria-disabled={!available(connector)}
            className="flex items-center gap-3 px-3 py-2.5 text-sm aria-disabled:text-muted-foreground"
          >
            <connector.Icon className="size-4 shrink-0" />
            <span className="min-w-0 grow shrink-0 basis-20 wrap-anywhere">{connector.label}</span>
            <span className="min-w-0 text-right text-settings-detail wrap-anywhere text-muted-foreground">
              {available(connector)
                ? connectorSummary(connector.id, bots, googleConnected)
                : t('settings.bots.comingSoon', 'Coming soon')}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The computer's bots, each opening its settings in place of this list. */
function ComputerBots({ computer }: { computer: BotSettingsComputer }): React.JSX.Element | null {
  const t = useTranslate()
  const bots = useHostBots(computer.hostId)
  if (bots.length === 0) {
    return null
  }
  const title = t('settings.bots.title', 'Bots')
  return (
    <section className={SETTINGS_GROUP_BLOCK_CLASS}>
      <SettingsSubsectionHeader title={title} />
      <SettingsGroupInsetList rowCount={bots.length} label={title}>
        {bots.map((bot) => (
          <SettingsInsetRow
            key={bot.id}
            icon={<BotAvatar bot={bot} className="size-6 rounded-md text-xs" />}
            title={bot.name}
            detail={[
              botDestinationLabel(bot),
              bot.paused
                ? t('bots.settingsPage.paused', 'Paused')
                : t('bots.settingsPage.active', 'Active')
            ].join(' · ')}
            onOpen={() => openBotSettingsPage(bot.id)}
            className="text-sm"
          />
        ))}
      </SettingsGroupInsetList>
    </section>
  )
}

function ServerEnableRow({
  hostId,
  host
}: {
  hostId: ExecutionHostId
  host: string
}): React.JSX.Element {
  const t = useTranslate()
  const { enabled, blocked, set } = useServerBotsEnabled(hostId, host)
  return (
    <SettingsSwitchRow
      label={t('settings.bots.enableOnHost', 'Enable bots on {{host}}', { host })}
      description={t(
        'settings.bots.enableOnHostDescription',
        'Allow bot messages and automations on {{host}} across paired devices. Turning this off hides bots everywhere but keeps files, memory and chats on {{host}}.',
        { host }
      )}
      checked={enabled ?? false}
      disabled={enabled === null || blocked}
      onChange={() => void set(!enabled)}
    />
  )
}

function ServerGroup({ computer }: { computer: BotSettingsComputer }): React.JSX.Element {
  const t = useTranslate()
  const relayed = useSyncExternalStore(
    subscribeRelayedWslHosts,
    () => relayedWslHostOf(computer.hostId),
    () => relayedWslHostOf(computer.hostId)
  )
  const { detail, wake } = useBotSettingsServerDetail(computer, t, relayed)
  if (detail === null) {
    return <LiveServerGroup computer={computer} />
  }
  return (
    <BotHostGroup icon={Server} title={computer.name} detail={detail}>
      {wake ? (
        <div className="py-4">
          <Button variant="outline" size="sm" onClick={() => void wakeRelayedWslHost(wake)}>
            {t('hosts.relayedWsl.wake', 'Wake')}
          </Button>
        </div>
      ) : null}
    </BotHostGroup>
  )
}

function LiveServerGroup({ computer }: { computer: BotSettingsComputer }): React.JSX.Element {
  const host = computer.name
  const needsBot = useBotHostNeedsBot(computer.hostId)
  return (
    <BotHostGroup icon={Server} title={host} detail={null}>
      {needsBot ? (
        <p role="status" className="py-4 text-settings-detail text-muted-foreground">
          {botHostNeedsBotMessage(host)}
        </p>
      ) : null}
      <ServerEnableRow hostId={computer.hostId} host={host} />
      <ComputerBots computer={computer} />
      <PairedHostServerAccessSwitches hostId={computer.hostId} />
      <ComputerConnectors computer={computer} />
      <GoogleAccountSettings target={botHostTarget(computer.hostId)} />
      <ComposioKeySection computer={computer} />
    </BotHostGroup>
  )
}

function ComposioKeySection({ computer }: { computer: BotSettingsComputer }): React.JSX.Element {
  const t = useTranslate()
  const description = computer.local
    ? t(
        'settings.bots.composioKeyDescription',
        'All bots on this computer share this key. Composio stores your app sign-ins.'
      )
    : t(
        'settings.bots.composioKeyOnHost',
        'All bots on {{host}} share this key. Composio stores your app sign-ins.',
        { host: computer.name }
      )
  const holder = useComposioEventsHolder(computer.hostId)
  const holderName = useAppStore((state) =>
    holder ? selectExecutionHostDisplayLabel(state, holder) : null
  )
  return (
    <section className={SETTINGS_GROUP_BLOCK_CLASS}>
      <SettingsSubsectionHeader
        title={t('settings.bots.composioKey', 'Composio key')}
        description={description}
      />
      <ComposioKeyControl hostId={computer.hostId} />
      {holder === null ? null : (
        <p role="status" className="text-xs text-muted-foreground">
          {t(
            'settings.bots.composioEventsElsewhere',
            'Composio events for this key go to {{holder}}. Use a separate key on {{host}}.',
            {
              holder:
                holderName ?? t('settings.bots.composioEventsAnotherComputer', 'another computer'),
              host: computer.name
            }
          )}
        </p>
      )}
    </section>
  )
}

/** The servers this computer is paired to and the hosts of agents shared with it, each with its
 *  switch for messages to bots here. */
function LocalPairedServers(): React.JSX.Element | null {
  const environments = useAppStoreKey('runtimeEnvironments')
  const sharedIds = useSharedBotHosts().map((host) => host.environmentId)
  const { servers, setAccess } = usePairedServerAgentAccess([
    ...environments.map((environment) => environment.id),
    ...sharedIds
  ])
  // A shared agent's host reads as the sidebar names it: a rename, else its owner's computer.
  const sharedLabels = useAppStore((state) =>
    sharedIds
      .map((id) => selectExecutionHostDisplayLabel(state, toRuntimeExecutionHostId(id)))
      .join('\n')
  ).split('\n')
  const labelOf = new Map(sharedIds.map((id, index) => [id, sharedLabels[index]]))
  return (
    <PairedServerAgentAccessSection
      servers={[...servers.values()].map((server) =>
        server.sharedAgentName && labelOf.get(server.environmentId)
          ? { ...server, serverName: labelOf.get(server.environmentId)! }
          : server
      )}
      onChange={(server, allowed) => setAccess(server.environmentId, allowed)}
    />
  )
}

/** This computer's group: its connectors, Google and Composio key; its switch is at the top. */
function LocalGroup({ computer }: { computer: BotSettingsComputer }): React.JSX.Element {
  return (
    <BotHostGroup icon={Laptop} title={computer.name} detail={null}>
      <ComputerBots computer={computer} />
      <LocalPairedServers />
      <ComputerConnectors computer={computer} />
      <GoogleAccountSettings target={botHostTarget(computer.hostId)} />
      <ComposioKeySection computer={computer} />
    </BotHostGroup>
  )
}

export function BotComputerGroup({
  computer
}: {
  computer: BotSettingsComputer
}): React.JSX.Element {
  return computer.local ? <LocalGroup computer={computer} /> : <ServerGroup computer={computer} />
}
