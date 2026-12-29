import type { CodexProvidersSettings } from '../../agent-accounts/codex/codex-providers'

// A launch recipe can leave the host. Credential lookup belongs at the final process boundary.
const PRIVATE_ENV =
  /^(?:OPENAI_|AZURE_OPENAI_|CHATGPT_|CODEX_|ORCAX?_CODEX_)|(?:^|_)(?:API|MCP)_KEY$/i

export function codexProviderPlanEnv(
  input: Record<string, string>,
  settings?: CodexProvidersSettings
): Record<string, string> {
  const references = new Set(
    settings?.codexProviders?.flatMap((provider) =>
      provider.apiKeyEnv ? [provider.apiKeyEnv.toUpperCase()] : []
    )
  )
  const entries = Object.entries(input)
  const secrets = new Set<string>()
  const safe = entries.filter(([key, value]) => {
    if (PRIVATE_ENV.test(key) || references.has(key.toUpperCase())) {
      if (value) {
        secrets.add(value)
      }
      return false
    }
    return true
  })
  return Object.fromEntries(safe.filter(([, value]) => !secrets.has(value)))
}
