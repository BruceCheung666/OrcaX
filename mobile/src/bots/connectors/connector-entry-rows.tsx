// Connectors' rows: the shared list's entries (the desktop's BotConnectorsSection rows), each with the
// status the owner acts on, as the phone's reads give it.
import { BOT_CONNECTOR_NAMES } from '../../../../src/shared/bots/bot-templates'
import { Fragment, type ReactNode } from 'react'
import { Blocks } from 'lucide-react-native'
import {
  botConnectorEntries,
  botToolAppSignsIn,
  type BotConnectorEntry
} from '../../../../src/shared/bots/bot-connector-entries'
import { botConnectorTitleLine } from '../../../../src/shared/bots/bot-connector-titles'
import type { BotToolProblem } from '../../../../src/shared/bot-tools'
import type { PhoneOwnTool } from '../tools/bot-tool-operations'
import { ListRow } from '../../components/list/ListGroup'
import type { Translate } from '../../i18n/mobile-i18n'
import type { MobilePalette } from '../../theme/mobile-theme'
import type { MobileComposio } from '../../session/native-chat/transcript/bot-cards/mobile-composio-store'
import type { PhoneBot } from '../host-bots-operations'
import { MobileBotTextButton } from '../MobileBotTextButton'
import { MobileConnectorLogo } from '../MobileConnectorSourceIcon'
import { ToolRow } from '../tools/MobileBotToolsPage'
import type { ConnectorPage } from './connector-pages'
import { botMcpAppLine } from '../../../../src/shared/bots/bot-app-lines'
import { AppLogoMark } from './MobileBotAddConnector'

const ICON = 20

type PhoneSignIn = NonNullable<MobileComposio['connections']>['connections'][number]

export type PhoneConnectorEntry = BotConnectorEntry<PhoneSignIn, PhoneOwnTool>

/** The services the bot's own record says it has, for the Settings row. */
export function connectorNames(bot: PhoneBot, hasHooks: boolean, t: Translate): string[] {
  return [
    bot.google === true && BOT_CONNECTOR_NAMES.google,
    hasHooks && t('bots.webhooks.name', 'Webhooks')
  ].filter((name): name is string => typeof name === 'string')
}

export type ConnectorRowsInput = {
  bot: PhoneBot
  /** The emails of the host's Google accounts read so far. */
  googleEmails: readonly string[]
  composio: MobileComposio
  /** The bot's tools and their check; null until read. */
  tools: { own: readonly PhoneOwnTool[]; problems: Record<string, BotToolProblem> | null } | null
  webhooksRow: ReactNode
  rereadComposio: () => void
  hostName: string
  online: boolean
  setPage: (page: ConnectorPage) => void
  t: Translate
  colors: MobilePalette
}

/** The reads the shared list is made from. */
export type PhoneConnectorSources = Pick<
  ConnectorRowsInput,
  'bot' | 'googleEmails' | 'composio' | 'tools' | 'hostName' | 't'
>

/** The shared list from the phone's reads; Connectors draws it, Needs you lists what needs the owner. */
export function phoneConnectorEntries(input: PhoneConnectorSources): PhoneConnectorEntry[] {
  const { bot, t } = input
  return botConnectorEntries(bot, {
    slack: () => ({ workspace: null, needsOwner: false, updateNeeded: false }),
    linearNeedsOwner: () => false,
    github: { installations: [], needsOwner: false },
    // Listed before Google is read, as the phone always has: its page says what's wrong.
    google: { emails: input.googleEmails },
    composio: {
      key: input.composio.status?.key,
      added: input.composio.status?.added === true,
      unread: input.composio.unread,
      connections: input.composio.connections?.connections ?? []
    },
    tools: input.tools ? { own: input.tools.own, problems: input.tools.problems ?? {} } : null,
    words: {
      webhooks: t('bots.webhooks.name', 'Webhooks'),
      viaComposio: t('bots.composio.viaComposio', 'via Composio'),
      composioApps: t('bots.composio.toolName', 'Composio apps'),
      titleSeparator: t('bots.connector.titleSeparator', ' · ')
    }
  })
}

/** Every row of the Connectors list, in the shared list's order. */
export function connectorRows(input: ConnectorRowsInput): ReactNode[] {
  const { setPage, t, colors } = input
  const separator = t('bots.connector.titleSeparator', ' · ')
  const composioFix = (problem: 'key' | 'unread') => {
    const fix =
      problem === 'key'
        ? {
            label: t('bots.composio.fixKey', 'Fix key'),
            onPress: () => setPage({ kind: 'composio-key' })
          }
        : { label: t('bots.composio.checkAgain', 'Check again'), onPress: input.rereadComposio }
    return {
      onPress: fix.onPress,
      button: (
        <MobileBotTextButton label={fix.label} disabled={!input.online} onPress={fix.onPress} />
      )
    }
  }
  const rows: ReactNode[] = []
  for (const entry of phoneConnectorEntries(input)) {
    const title = botConnectorTitleLine(entry.title, separator)
    switch (entry.kind) {
      case 'google':
        rows.push(
          <ListRow
            key={entry.key}
            leading={<MobileConnectorLogo source="google" size={ICON} />}
            title={title}
            subtitle={input.googleEmails.length > 0 ? input.googleEmails.join(', ') : undefined}
            subtitleLines={1}
            navigates
            onPress={() => setPage({ kind: 'google' })}
          />
        )
        break
      case 'webhooks':
        if (input.webhooksRow) {
          rows.push(<Fragment key={entry.key}>{input.webhooksRow}</Fragment>)
        }
        break
      case 'composio': {
        const { connection, problem } = entry
        const via = t('bots.composio.viaComposio', 'via Composio')
        rows.push(
          <ListRow
            key={entry.key}
            leading={<AppLogoMark slug={connection.app} />}
            title={title}
            subtitle={
              problem
                ? `${composioProblemLine(problem, t)}${separator}${via}`
                : connection.status === 'active'
                  ? connection.label
                    ? `${connection.label}${separator}${via}`
                    : t('bots.composio.viaComposioLine', 'Via Composio')
                  : t('bots.composio.signedOut', 'Signed out · {{via}}', { via })
            }
            subtitleColor={problem ? colors.agentQuestion : undefined}
            subtitleLines={1}
            // As the desktop's row: a Composio problem's one fix sits on every app it pauses.
            accessory={problem ? composioFix(problem).button : undefined}
            navigates={!problem}
            onPress={() =>
              setPage({ kind: 'composio', app: connection.app, label: connection.label })
            }
          />
        )
        break
      }
      case 'composio-problem': {
        const { problem } = entry
        const fix = composioFix(problem)
        rows.push(
          <ListRow
            key={entry.key}
            leading={<Blocks size={ICON} color={colors.textSecondary} />}
            title={title}
            subtitle={composioProblemLine(problem, t)}
            subtitleColor={colors.agentQuestion}
            subtitleLines={1}
            onPress={fix.onPress}
            accessory={fix.button}
          />
        )
        break
      }
      case 'app':
        rows.push(
          <ToolRow
            key={entry.key}
            title={title}
            // As the desktop's: a browser sign-in app reads as signed in once checked, unless its
            // saved values mean nothing signs in.
            line={
              entry.app?.signIn === 'browser' &&
              botToolAppSignsIn(entry) &&
              !entry.problem &&
              input.tools?.problems != null
                ? t('bots.tools.face.signedIn', 'Signed in')
                : entry.app
                  ? botMcpAppLine(entry.app, t)
                  : undefined
            }
            leading={entry.app ? <AppLogoMark slug={entry.app.id} /> : undefined}
            tool={entry.tool}
            problem={entry.problem}
            hostName={input.hostName}
            disabled={!input.online}
            onOpen={(signIn) => setPage({ kind: 'tool', name: entry.tool.name, signIn })}
          />
        )
        break
    }
  }
  return rows
}

function composioProblemLine(problem: 'key' | 'unread', t: Translate): string {
  return problem === 'key'
    ? t('bots.composio.keyRejected', 'Key not accepted')
    : t('bots.composio.signInsUnreadShort', 'Couldn’t read sign-ins')
}
