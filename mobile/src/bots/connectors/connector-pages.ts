// The pages Connectors opens in place of its list; `from` is where a setup's Close returns.
import type { GoogleServiceChoice } from '../../../../src/shared/google/google-scopes'

/** What Google's sign-in asks for; absent services: what the account has, else all. */
export type GoogleSignInAsk = {
  account?: string
  services?: GoogleServiceChoice[]
  /** Signs a saved account in through this computer's app, as a setup that just made it does. */
  currentApp?: boolean
}

export type ConnectorPage =
  | { kind: 'list' }
  | { kind: 'add' }
  /** `account`: opens on that account's page. */
  | { kind: 'google'; account?: string }
  /** `signedIn`: back from Google's sign-in, which never opens again from here; `setup` when the chat's setup
   *  asked for it, so turning Google on also answers its step. */
  | { kind: 'google-connect'; from: ConnectorPage; signedIn?: 'connect' | 'setup' }
  /** Google's sign-in, as Reconnect, Allow again and Add another account start it. `next`: `connect` goes
   *  on to turn Google on, `setup` also answers the chat's setup. */
  | {
      kind: 'google-sign-in'
      ask: GoogleSignInAsk
      from: ConnectorPage
      next?: 'connect' | 'setup'
      /** Google warns about an app that is the person's own and brand new. */
      newApp?: true
    }
  | { kind: 'composio'; app: string; label: string | null }
  | { kind: 'composio-connect'; app: { slug: string; name: string }; from: ConnectorPage }
  /** The desktop's Fix key: a new key for the one Composio refuses. */
  | { kind: 'composio-key' }
  /** An app the bot has as a tool; `signIn` opens on its sign-in, `editing` on its Edit page. */
  | { kind: 'tool'; name: string; signIn: boolean; editing?: boolean }
  /** Add by URL; `preset`: a listed app's address and name, to add as they are or change first. */
  | { kind: 'add-tool'; preset?: { source: string; name: string }; from: ConnectorPage }

export type AccountConnectorPage = Extract<
  ConnectorPage,
  {
    kind:
      | 'google'
      | 'google-connect'
      | 'google-sign-in'
      | 'composio'
      | 'composio-connect'
      | 'composio-key'
  }
>

/** How deep a page sits under Connectors' list: one below the page it opened from. */
export function connectorPageDepth(page: ConnectorPage): number {
  if (page.kind === 'list') {
    return 0
  }
  const depth = 'from' in page ? connectorPageDepth(page.from) + 1 : 1
  return page.kind === 'tool' && page.editing ? depth + 1 : depth
}

/** A page's level: its kind and whose it is, so a sign-in finishing on the same page stays put. */
export function connectorPageLevel(page: ConnectorPage): string {
  const whose =
    'account' in page
      ? page.account
      : 'app' in page
        ? typeof page.app === 'string'
          ? page.app
          : page.app.slug
        : 'name' in page
          ? `${page.name}${page.editing ? ':edit' : ''}`
          : ''
  return `${connectorPageDepth(page)}:${page.kind}:${whose ?? ''}`
}
