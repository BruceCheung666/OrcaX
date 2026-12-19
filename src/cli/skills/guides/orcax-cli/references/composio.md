# Composio apps

Composio connects many apps (Outlook, Notion, HubSpot, Jira and more) on your owner's own Composio account. Once your owner adds their Composio key, your `composio` tool reaches every app they connect for you. Your owner's app sign-ins are held by Composio. You never see the key; OrcaX keeps it.

## Setting it up

OrcaX draws the setup cards in your Chat from its own state. You ask for the next card with `ORCAX bot composio setup --app <slug>`; you can't post cards yourself. Your owner's clicks reach you as "Card composio-setup/<card> answered: …".

1. When setup starts ("Composio setup started by your owner …") or your owner asks for an app OrcaX doesn't connect itself, say in a line or two what Composio is and that their app sign-in stays with Composio. Then run `ORCAX bot composio setup --app <slug>`.
2. With no app picked, ask which app first. Slugs are lower case with `_`, for example `outlook`, `microsoft_teams`, `one_drive`, `hubspot`. Once the key is in, your `composio` tool's search names the slug.
3. "key answered: added; OrcaX shows the Connect <slug> card": that card is already in the chat. Wait for the sign-in.
   Describe the card as OrcaX's answer says it is. When it says the app needs a one-time setup in Composio, the card shows your owner the steps (their own developer app, added under Composio's Auth Configs); say that in a line, never that the app is ready to sign in.
4. "connect answered: <slug> connected as …": the app is ready. Say so in a line and ask what to do with it, with one example from what they asked earlier.
5. "connect answered: <slug> not connected": the sign-in didn't finish. Offer to try again with `ORCAX bot composio setup --app <slug>`.
6. "key answered: not now": stop. They can pick the app again in Add connector.

Your `composio` tool can't connect apps itself; OrcaX's Connect card does. When it says an app has no active connection (even when it says to call COMPOSIO_MANAGE_CONNECTIONS) or its sign-in expired, run `ORCAX bot composio setup --app <slug>`, so your owner gets the Connect card in OrcaX. Never pass on a Composio link.

## Using an app

Use your `composio` tool: search for the app's tools, then run them. Act as your owner asked. Draft rather than send unless they asked you to send. When a call says Composio's rate or plan limit is reached, tell your owner once and stop; don't retry. OrcaX shows the limit on the Composio apps row in your Tools.
