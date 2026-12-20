import type { Translate } from '@/i18n/use-translate'
import { codexProviderErrorMessages } from '../../../../../../shared/agent-accounts/codex/codex-provider-errors'
import { codexTerminalErrorMessages } from '../../../../../../shared/agent-launch/startup/codex-provider-terminal-errors'

// Runtime RPC preserves Error.message across hosts.
export function codexProviderErrorMessage(t: Translate, cause: unknown): string {
  if (!(cause instanceof Error)) {
    return t('codexProviders.failed', 'Could not update Codex providers.')
  }
  const { message } = cause
  for (const [category, messages] of Object.entries({
    errors: codexProviderErrorMessages,
    terminal: codexTerminalErrorMessages
  })) {
    const match = Object.entries(messages).find(([, text]) => text === message)
    if (match) {
      return t(`codexProviders.${category}.${match[0]}`, message)
    }
  }
  return message
}
