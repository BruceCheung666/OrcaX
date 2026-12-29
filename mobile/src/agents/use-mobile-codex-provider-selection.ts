import { useState } from 'react'
import {
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../../src/shared/agent-accounts/codex/codex-providers'
import { hasMobileProvider } from './mobile-codex-providers'

/** A new draft can adopt the execution host's default once. A reload must never replace a pinned ID. */
export function useMobileCodexProviderSelection(
  owner: string | null,
  settings: CodexProvidersSettings | null | undefined
) {
  const [pinned, setPinned] = useState<{ owner: string; id: string } | null>(null)
  const id =
    owner && pinned?.owner === owner
      ? pinned.id
      : owner && settings
        ? resolveCodexProvider(settings)?.id
        : undefined
  if (owner && id && pinned?.owner !== owner) {
    setPinned({ owner, id })
  } else if (pinned && pinned.owner !== owner) {
    setPinned(null)
  }
  return {
    codexProviderId: id,
    available: hasMobileProvider(settings ?? undefined, id),
    select: (next: string) => {
      if (owner && hasMobileProvider(settings ?? undefined, next)) {
        setPinned({ owner, id: next })
      }
    }
  }
}
