import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { validCodexModel } from '../../../../../../shared/agent-accounts/codex/codex-profiles'

type Props = {
  models: string[]
  model: string
  modelText: string
  busy: boolean
  invalid: boolean
  onChange: (text: string) => void
  onDefault: (model: string) => void
  fetchModels?: () => Promise<void>
}

export function CodexProfileModelFields({
  models,
  model,
  modelText,
  busy,
  invalid,
  onChange,
  onDefault,
  fetchModels
}: Props): React.JSX.Element {
  const t = useTranslate()
  const modelsId = useId()
  const defaultId = useId()
  const allowed = models.filter(validCodexModel)
  return (
    <>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor={modelsId}>
            {t('settings.agents.codexProfiles.models', 'Model IDs, separated by commas')}
          </Label>
          {fetchModels ? (
            <Button type="button" variant="outline" size="sm" onClick={() => void fetchModels()}>
              {t('settings.agents.codexProfiles.fetch', 'Fetch models from provider')}
            </Button>
          ) : null}
        </div>
        <Textarea
          id={modelsId}
          rows={2}
          className="min-h-0"
          value={modelText}
          spellCheck={false}
          placeholder={t('settings.agents.codexProfiles.example', 'e.g. {{value}}', {
            value: 'gpt-5.4, gpt-5.3-codex'
          })}
          aria-invalid={invalid}
          onChange={(event) => onChange(event.target.value)}
        />
        {invalid ? (
          <p role="alert" className="text-xs text-destructive">
            {t(
              'settings.agents.codexProfiles.modelLimit',
              'Enter 1–128 valid model IDs without spaces.'
            )}
          </p>
        ) : !fetchModels ? (
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.agents.codexProfiles.fetchAfterSave',
              'Save this provider before fetching its models.'
            )}
          </p>
        ) : null}
      </div>
      {allowed.length ? (
        <div className="space-y-2">
          <Label htmlFor={defaultId}>
            {t('settings.agents.codexProfiles.defaultModel', 'Default model')}
          </Label>
          <Select value={model} disabled={busy} onValueChange={onDefault}>
            <SelectTrigger id={defaultId} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {allowed.map((id) => (
                <SelectItem key={id} value={id}>
                  {id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </>
  )
}
