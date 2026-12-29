import * as z from 'zod'
import {
  isCodexProviderId,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../../src/shared/agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../../src/shared/agent-launch/catalog/agent-destination'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../src/shared/agent-launch/contracts/agent-launch-runtime-capability'
import { translate } from '../i18n/mobile-i18n'

// Only the execution host needs connection details and credentials.
const providerSchema = z
  .object({
    id: z.string().refine(isCodexProviderId),
    name: z.string().min(1),
    enabled: z.boolean(),
    model: z.string().min(1),
    models: z.array(z.string()),
    modelCapabilities: z
      .array(
        z.object({
          id: z.string(),
          efforts: z.array(z.string()).optional(),
          defaultEffort: z.string().optional(),
          serviceTiers: z.array(z.string()).optional()
        })
      )
      .optional()
  })
  .transform((provider) => ({ ...provider, baseUrl: '' }))

export const mobileProviderSettingsSchema = z.object({
  codexProviders: z.array(providerSchema).optional().catch([]),
  defaultCodexProviderId: z.string().refine(isCodexProviderId).nullish().catch(null)
})

export function mobileProviderSettings(raw: unknown): CodexProvidersSettings {
  return mobileProviderSettingsSchema.safeParse(raw).data ?? {}
}

export function supportsCodexProviders(
  capabilities: readonly string[] | null | undefined
): boolean {
  return capabilities?.includes(AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY) === true
}

export function providerUnavailableMessage(): string {
  return translate(
    'agents.codexProvider.unavailable',
    'Choose an enabled Codex provider on this host.'
  )
}

export function providerUpdateMessage(): string {
  return translate(
    'agents.codexProvider.update',
    'Update OrcaX on this host to use Third-party Codex.'
  )
}

export function assertMobileDestination(
  agent: unknown,
  codexProviderId: string | undefined,
  capabilities: readonly string[] | null | undefined
): void {
  if (agent === THIRD_PARTY_CODEX && !supportsCodexProviders(capabilities)) {
    throw new Error(providerUpdateMessage())
  }
  if (
    agent === THIRD_PARTY_CODEX
      ? !isCodexProviderId(codexProviderId)
      : codexProviderId !== undefined
  ) {
    throw new Error(providerUnavailableMessage())
  }
}

export function hasMobileProvider(
  settings: CodexProvidersSettings | undefined,
  id: string | undefined
): boolean {
  return Boolean(settings && id && resolveCodexProvider(settings, id))
}

export function enabledCodexProviders(settings: CodexProvidersSettings) {
  return (settings.codexProviders ?? []).filter((provider) =>
    resolveCodexProvider(settings, provider.id)
  )
}

export function codexProviderLabel(
  settings: CodexProvidersSettings,
  id: string | null | undefined
): string {
  return settings.codexProviders?.find((provider) => provider.id === id)?.name ?? id ?? ''
}

export function mobileDestinationLabel(
  agent: string,
  label: string,
  id?: string,
  settings: CodexProvidersSettings = {}
): string {
  return agent === THIRD_PARTY_CODEX && id
    ? `${label} · ${codexProviderLabel(settings, id)}`
    : label
}
