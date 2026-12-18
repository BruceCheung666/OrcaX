import { useId } from 'react'
import { useFieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { Translate } from '@/i18n/use-translate'
import type { CodexProfileToolFailure } from '../../../../../../shared/agent-accounts/codex/codex-profile-tools'

export function profileErrorMessage(
  failure: CodexProfileToolFailure,
  path: string,
  t: Translate
): string {
  switch (failure.problem) {
    case 'directory': {
      // Older execution hosts only report "directory". Absolute paths need the host's home.
      const reason =
        failure.directoryReason ??
        (/^~[\\/]\.codex[\\/]*$/.test(path.trim()) ? 'defaultHome' : undefined)
      switch (reason) {
        case 'defaultHome':
          return t(
            'settings.agents.codexProfiles.directoryDefaultHome',
            '~/.codex is the default Codex home on the execution host. Run Codex with the “System default” account or choose a separate directory for this profile.'
          )
        case 'reserved':
          return t(
            'settings.agents.codexProfiles.directoryReserved',
            'This path overlaps a reserved directory on the execution host. Choose a separate directory.'
          )
        case 'missing':
          return t(
            'settings.agents.codexProfiles.directoryMissing',
            'No directory was found at this path on the execution host. Check the path and its parent directory.'
          )
        case 'symlink':
          return t(
            'settings.agents.codexProfiles.directorySymlink',
            'The path contains a symbolic link. Enter the real directory path on the execution host.'
          )
        case 'owner':
          return t(
            'settings.agents.codexProfiles.directoryOwner',
            'Choose a directory owned by the current user on the execution host.'
          )
        case 'writable':
          return t(
            'settings.agents.codexProfiles.directoryWritable',
            'The group or other users can write to this directory. Remove group and other write permissions on the execution host.'
          )
        case undefined:
          break
      }
      return t(
        'settings.agents.codexProfiles.directoryError',
        'Cannot use this directory on the execution host. Check the path, permissions and files in the directory.'
      )
    }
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

export function ProfileError({ message }: { message: string }): React.JSX.Element {
  return (
    <p role="alert" className="text-xs text-destructive">
      {message}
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
