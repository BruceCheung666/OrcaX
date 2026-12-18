import React, { Suspense, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { botTarget } from '@/lib/bot-hosts'
import { toast } from 'sonner'
import type { BotConnectorId } from './AddConnectorDialog'
import { refreshGoogle } from './google/google-connect-client'
import {
  answerGoogleSetup,
  startGoogleSetupInChat
} from './google/setup-cards/google-setup-run-store'
import { botErrorMessage } from './bot-presentation'
import { openTelegramSetup } from './telegram/TelegramSetupMount'
import type { Bot } from '../../../../shared/bot-types'
import { googleBotConnectState } from '../../../../shared/google/google-bot-connect-state'

const IMessageSetupDialog = lazy(() => import('./imessage/IMessageSetupDialog'))
const BotLarkSetupDialog = lazy(() =>
  import('./lark/BotLarkSetupDialog').then((module) => ({
    default: module.BotLarkSetupDialog
  }))
)
const GoogleAccountsDialog = lazy(() =>
  import('./google/GoogleAccountsChoice').then((module) => ({
    default: module.GoogleAccountsDialog
  }))
)
const GoogleHostChoiceDialog = lazy(() =>
  import('./google/GoogleHostChoiceDialog').then((module) => ({
    default: module.GoogleHostChoiceDialog
  }))
)

export function useConnectorSetup(bot: Bot): {
  start: (connector: BotConnectorId) => void
  dialogs: React.JSX.Element
} {
  const [setupOpen, setSetupOpen] = useState<BotConnectorId | 'google-accounts' | null>(null)
  const start = (connector: BotConnectorId): void => {
    if (connector === 'google') {
      void refreshGoogle(botTarget(bot)).then((view) => {
        const host =
          view.status === 'ready'
            ? googleBotConnectState({
                allowed: bot.google === true,
                client: view.google.client,
                accounts: view.google.accounts
              }).host
            : 'no-app'
        if (host === 'connected') {
          setSetupOpen('google-accounts')
        } else if (host === 'no-app') {
          setSetupOpen('google')
        } else {
          // The app is here: only the owner's sign-in is left, on the setup's own sign-in card.
          void startGoogleSetupInChat(bot, 'add-connector')
            .then(() => answerGoogleSetup(bot, 'path', ['import']))
            .catch((error: unknown) => toast.error(botErrorMessage(error)))
        }
      })
      return
    }
    if (connector === 'telegram') {
      openTelegramSetup(bot)
      return
    }
    setSetupOpen(connector)
  }
  const dialogs = (
    <Suspense fallback={null}>
      {setupOpen === 'imessage' && (
        <IMessageSetupDialog key={bot.hostId + bot.id} bot={bot} close={() => setSetupOpen(null)} />
      )}
      {setupOpen === 'lark' ? (
        <BotLarkSetupDialog
          bot={bot}
          open
          onOpenChange={(next) => setSetupOpen(next ? 'lark' : null)}
        />
      ) : null}
      {setupOpen === 'google-accounts' ? (
        <GoogleAccountsDialog
          bot={bot}
          open
          onOpenChange={(next) => setSetupOpen(next ? 'google-accounts' : null)}
        />
      ) : null}
      {setupOpen === 'google' ? (
        <GoogleHostChoiceDialog
          bot={bot}
          open
          onOpenChange={(next) => setSetupOpen(next ? 'google' : null)}
        />
      ) : null}
    </Suspense>
  )
  return { start, dialogs }
}
