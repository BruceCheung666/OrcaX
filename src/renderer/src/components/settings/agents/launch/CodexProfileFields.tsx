import { useId } from 'react'
import { useFieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { CodexProfileToolProblem } from '../../../../../../shared/agent-accounts/codex/codex-profile-tools'

function toolError(problem: CodexProfileToolProblem, t: ReturnType<typeof useTranslate>): string {
  switch (problem) {
    case 'directory':
      return t(
        'settings.agents.codexProfiles.directoryError',
        'Choose a private, independent directory on this host. Links and the official Codex home are not allowed.'
      )
    case 'occupied':
      return t(
        'settings.agents.codexProfiles.occupied',
        'That directory already exists. Link it or enter a new path.'
      )
    case 'duplicate':
      return t(
        'settings.agents.codexProfiles.directoryDuplicate',
        'Another profile already uses this directory.'
      )
    case 'config':
      return t(
        'settings.agents.codexProfiles.configError',
        'Check the model, provider and Responses API URL in config.toml.'
      )
    case 'credentials':
      return t(
        'settings.agents.codexProfiles.credentialsError',
        'Use a dedicated API key variable or an auth.json containing only an API key. ChatGPT login is unsafe here.'
      )
    case 'changed':
      return t(
        'settings.agents.codexProfiles.fileChanged',
        'The provider changed. Read the directory again before saving.'
      )
    case 'models':
      return t(
        'settings.agents.codexProfiles.modelsError',
        'Couldn’t fetch models. Check the provider and key or enter model IDs manually.'
      )
    case 'unavailable':
      return t(
        'settings.agents.updateHost',
        'Update this server to edit its agent launch settings.'
      )
  }
}

export function ProfileError({ problem }: { problem: CodexProfileToolProblem }): React.JSX.Element {
  const t = useTranslate()
  return (
    <p role="alert" className="text-xs text-destructive">
      {toolError(problem, t)}
    </p>
  )
}

export function ProfileField({
  label,
  description,
  value,
  placeholder,
  error,
  onChange,
  autoFocus
}: {
  label: string
  description?: string
  value: string
  placeholder: string
  error: boolean | string
  onChange: (value: string) => void
  autoFocus?: boolean
}): React.JSX.Element {
  const id = useId()
  const field = useFieldError(error)
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={id}>{label}</Label>
        {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
      </div>
      <Input
        {...field.props}
        id={id}
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className="h-7"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
      {field.hint}
    </div>
  )
}
