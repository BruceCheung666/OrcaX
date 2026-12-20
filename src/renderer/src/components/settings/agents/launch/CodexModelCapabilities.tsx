import { useState } from 'react'
import {
  CODEX_PROVIDER_EFFORTS,
  CODEX_PROVIDER_SERVICE_TIERS,
  type CodexProviderModelCapabilities
} from '../../../../../../shared/agent-accounts/codex/codex-providers'
import { useTranslate } from '@/i18n/use-translate'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogDisclosure } from '@/components/ui/dialog-parts'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'

export function CodexModelCapabilities({
  models,
  capabilities,
  setCapabilities
}: {
  models: string[]
  capabilities: CodexProviderModelCapabilities[]
  setCapabilities: (value: CodexProviderModelCapabilities[]) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const [selected, setSelected] = useState('')
  const id = models.includes(selected) ? selected : models[0]
  if (!id) {
    return null
  }
  const current = capabilities.find((item) => item.id === id) ?? { id }
  function patch(values: Partial<CodexProviderModelCapabilities>): void {
    const updated = { ...current, ...values }
    if (updated.defaultEffort && !updated.efforts?.includes(updated.defaultEffort)) {
      delete updated.defaultEffort
    }
    setCapabilities([...capabilities.filter((item) => item.id !== id), updated])
  }
  function choices(
    key: 'efforts' | 'serviceTiers',
    label: string,
    values: readonly string[]
  ): React.JSX.Element {
    const enabled = current[key] ?? []
    return (
      <fieldset className="space-y-1">
        <legend className="text-xs text-muted-foreground">{label}</legend>
        <div className="flex flex-wrap gap-x-3 gap-y-2">
          {values.map((value) => (
            <label key={value} className="flex items-center gap-1.5">
              <Checkbox
                size="sm"
                checked={enabled.includes(value)}
                onCheckedChange={(checked) =>
                  patch({
                    [key]: checked ? [...enabled, value] : enabled.filter((item) => item !== value)
                  })
                }
              />
              {value}
            </label>
          ))}
        </div>
      </fieldset>
    )
  }
  return (
    <DialogDisclosure
      variant="plain"
      label={t('codexProviders.capabilities', 'Reasoning and service tiers')}
    >
      <div className="space-y-3 text-xs">
        <Select value={id} onValueChange={setSelected}>
          <SelectTrigger className="w-full" aria-label={t('codexProviders.model', 'Model')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model} value={model}>
                {model}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {choices(
          'efforts',
          t('codexProviders.effort', 'Supported reasoning levels'),
          CODEX_PROVIDER_EFFORTS
        )}
        {current.efforts?.length ? (
          <Select
            value={current.defaultEffort ?? 'auto'}
            onValueChange={(value) =>
              patch({ defaultEffort: value === 'auto' ? undefined : value })
            }
          >
            <SelectTrigger
              className="w-full"
              aria-label={t('codexProviders.defaultEffort', 'Default reasoning level')}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">
                {t('codexProviders.autoEffort', 'Use model default')}
              </SelectItem>
              {current.efforts.map((effort) => (
                <SelectItem key={effort} value={effort}>
                  {effort}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {choices(
          'serviceTiers',
          t('codexProviders.tiers', 'Supported service tiers'),
          CODEX_PROVIDER_SERVICE_TIERS
        )}
      </div>
    </DialogDisclosure>
  )
}
