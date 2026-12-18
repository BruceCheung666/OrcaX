import { useId } from 'react'
import type { WorkspaceNamePreview } from '../../../../../shared/workspace/workspace'
import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

export function ProjectDirectoryField({
  directory,
  preview,
  invalid,
  busy,
  onChange,
  submit,
  action
}: {
  directory: string
  preview?: WorkspaceNamePreview
  invalid: boolean
  busy: boolean
  onChange: (value: string) => void
  submit: () => Promise<void>
  action?: React.ReactNode
}): React.JSX.Element {
  const directoryId = useId()
  const t = useTranslate()
  return (
    <div className="space-y-2">
      <Label variant={action ? 'default' : 'dialog-field'} htmlFor={directoryId}>
        {t('newWorkspace.naming.projectDirectory', 'Project directory')}
      </Label>
      <div className="flex min-w-0 items-center gap-2">
        <Input
          id={directoryId}
          disabled={busy}
          className="min-w-0 flex-1"
          spellCheck={false}
          variant="code"
          aria-invalid={invalid || !!preview?.taken}
          aria-describedby={`${directoryId}-hint`}
          placeholder={
            preview?.directory ?? t('auto.components.NewWorkspaceComposerCard.branchAuto', 'Auto')
          }
          value={directory}
          onChange={(event) => {
            onChange(event.target.value)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void submit()
            }
          }}
        />
        {action}
      </div>
      <div id={`${directoryId}-hint`} className="text-xs">
        {invalid || preview?.taken ? (
          <p className="text-destructive" role="alert">
            {invalid
              ? t(
                  'newWorkspace.naming.projectInvalid',
                  'Enter a folder name or an absolute path to a new folder.'
                )
              : t('newWorkspace.naming.taken', 'This directory is in use. Choose another name.')}
          </p>
        ) : preview ? (
          <p className="break-all font-mono text-muted-foreground" dir="ltr">
            {preview.root}
          </p>
        ) : (
          <p className="text-muted-foreground">
            {t(
              'newWorkspace.naming.projectHint',
              'Enter a folder name under the default projects directory or an absolute path on this host.'
            )}
          </p>
        )}
      </div>
    </div>
  )
}
