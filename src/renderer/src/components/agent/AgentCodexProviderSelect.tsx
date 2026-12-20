import { useTranslate } from '@/i18n/use-translate'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { resolveCodexProvider } from '../../../../shared/agent-accounts/codex/codex-providers'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'

export function AgentCodexProviderSelect({
  entry,
  disabled,
  onSelect
}: {
  entry: AgentPickerEntry
  disabled?: boolean
  onSelect: (id: string) => void
}) {
  const t = useTranslate()
  const provider = resolveCodexProvider(entry, entry.codexProviderId)
  const available = entry.codexProviders?.filter((row) => row.enabled) ?? []
  const label = t('agentPicker.codexProvider', 'Provider')
  const unavailable = Boolean(entry.codexProviderId && !provider)
  return (
    <div className="shrink-0 space-y-1 px-2 py-1.5" onKeyDown={(event) => event.stopPropagation()}>
      <div className="flex min-w-0 items-center gap-2">
        <span className="text-xs text-muted-foreground">{label}</span>
        <Select
          value={provider?.id ?? ''}
          disabled={disabled || !available.length}
          onValueChange={onSelect}
        >
          <SelectTrigger
            size="xs"
            className="min-w-0 flex-1"
            aria-label={label}
            aria-invalid={unavailable || undefined}
          >
            <SelectValue placeholder={t('agentPicker.chooseCodexProvider', 'Choose a provider')} />
          </SelectTrigger>
          <SelectContent position="popper" align="start">
            {available.map((row) => (
              <SelectItem key={row.id} value={row.id}>
                <span className="block max-w-52 truncate">{row.name}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {!available.length || unavailable ? (
        <p role="status" className="text-xs text-muted-foreground">
          {!available.length
            ? t(
                'agentPicker.noCodexProviders',
                'Set up a provider in Agents settings on this host.'
              )
            : t(
                'agentPicker.codexProviderUnavailable',
                'This provider is unavailable. Choose another provider.'
              )}
        </p>
      ) : null}
    </div>
  )
}
