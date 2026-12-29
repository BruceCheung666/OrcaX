import { Check } from 'lucide-react-native'
import type { CodexProvidersSettings } from '../../../src/shared/agent-accounts/codex/codex-providers'
import { ListGroup, ListRow, SectionHeader } from '../components/list/ListGroup'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { codexProviderLabel, enabledCodexProviders } from './mobile-codex-providers'

export function MobileCodexProviderPicker({
  settings,
  selected,
  onSelect,
  onBack,
  disabled
}: {
  settings: CodexProvidersSettings
  selected?: string
  onSelect: (id: string) => void
  onBack?: () => void
  disabled?: boolean
}) {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const providers = enabledCodexProviders(settings)
  const missing = selected && !providers.some((provider) => provider.id === selected)
  return (
    <>
      <SectionHeader title={t('agents.codexProvider.title', 'Codex provider')} />
      <ListGroup>
        {onBack ? (
          <ListRow title={t('agents.codexProvider.back', 'Back to agents')} onPress={onBack} />
        ) : null}
        {missing ? (
          <ListRow
            title={codexProviderLabel(settings, selected)}
            subtitle={t('agents.codexProvider.missing', 'Unavailable on this host')}
            disabled
          />
        ) : null}
        {providers.map((provider) => (
          <ListRow
            key={provider.id}
            title={provider.name}
            subtitle={provider.model}
            value={
              settings.defaultCodexProviderId === provider.id
                ? t('agents.codexProvider.default', 'Host default')
                : undefined
            }
            accessory={
              selected === provider.id ? <Check size={16} color={colors.textPrimary} /> : undefined
            }
            disabled={disabled}
            onPress={() => onSelect(provider.id)}
          />
        ))}
        {!providers.length ? (
          <ListRow
            title={t('agents.codexProvider.none', 'No enabled providers')}
            subtitle={t(
              'agents.codexProvider.manage',
              'Manage Codex providers in Settings → Agents on this host’s desktop.'
            )}
            disabled
          />
        ) : null}
      </ListGroup>
    </>
  )
}

export function MobileCodexProviderAccounts({
  codexProviders,
  defaultCodexProviderId
}: CodexProvidersSettings) {
  const t = useMobileTranslation()
  return codexProviders?.length ? (
    <>
      <SectionHeader title={t('agents.codexProvider.agent', 'Third-party Codex')} />
      <ListGroup>
        {codexProviders.map((provider) => (
          <ListRow
            key={provider.id}
            title={provider.name}
            subtitle={provider.model}
            value={
              !provider.enabled
                ? t('agents.codexProvider.disabled', 'Disabled')
                : provider.id === defaultCodexProviderId
                  ? t('agents.codexProvider.default', 'Host default')
                  : undefined
            }
          />
        ))}
      </ListGroup>
    </>
  ) : null
}
