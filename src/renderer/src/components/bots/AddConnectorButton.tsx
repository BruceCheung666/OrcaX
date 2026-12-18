import React, { useState } from 'react'
import { LazyAddConnectorDialog } from './lazy-bot-dialogs'
import { useConnectorSetup } from './ConnectorSetupDialogs'
import type { Bot } from '../../../../shared/bot-types'

/** Add a connector: `trigger` opens the connector list, and a pick continues in its setup dialog. */
export function AddConnectorButton({
  bot,
  trigger
}: {
  bot: Bot
  trigger: (open: () => void) => React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const setup = useConnectorSetup(bot)
  return (
    <>
      {trigger(() => setOpen(true))}
      {open ? (
        <LazyAddConnectorDialog
          bot={bot}
          open={open}
          onOpenChange={setOpen}
          onAdd={(connector) => {
            setOpen(false)
            setup.start(connector)
          }}
        />
      ) : null}
      {setup.dialogs}
    </>
  )
}
