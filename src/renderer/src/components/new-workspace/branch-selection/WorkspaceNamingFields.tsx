import { useId } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type {
  WorkspaceNamePreview,
  WorkspacePlan,
  WorkspaceNaming
} from '../../../../../shared/workspace/workspace'
import { workspaceNamingIssue } from '../../../../../shared/workspace/naming/workspace-directory'

export function WorkspaceNamingFields({
  naming,
  preview,
  showBranch,
  onChange
}: {
  naming?: WorkspacePlan
  preview?: WorkspaceNamePreview
  showBranch: boolean
  onChange: (change: WorkspaceNaming) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const issue = workspaceNamingIssue(naming, preview)
  const auto = t('auto.components.NewWorkspaceComposerCard.branchAuto', 'Auto')
  return (
    <div className="space-y-1.5">
      <div className="flex min-w-0 flex-wrap gap-2">
        <div className="min-w-0 flex-1 basis-36 space-y-1">
          <Label htmlFor={id} variant="settings">
            {t('newWorkspace.naming.directory', 'Workspace directory')}
          </Label>
          <Input
            id={id}
            density="compact"
            variant="code"
            spellCheck={false}
            aria-invalid={issue === 'directory' || issue === 'taken'}
            aria-describedby={`${id}-hint`}
            value={naming?.directory ?? ''}
            placeholder={preview?.directory ?? auto}
            onChange={(event) => onChange({ directory: event.target.value || undefined })}
          />
        </div>
        {showBranch && (
          <div className="min-w-0 flex-1 basis-36 space-y-1">
            <Label htmlFor={`${id}-branch`} variant="settings">
              {t('newWorkspace.naming.branch', 'Default new branch')}
            </Label>
            <Input
              id={`${id}-branch`}
              density="compact"
              variant="code"
              spellCheck={false}
              maxLength={256}
              aria-invalid={issue === 'branch'}
              aria-describedby={`${id}-hint`}
              value={naming?.branch ?? ''}
              placeholder={preview?.branch ?? auto}
              onChange={(event) => onChange({ branch: event.target.value || undefined })}
            />
          </div>
        )}
      </div>
      <div id={`${id}-hint`} className="text-2xs">
        {issue ? (
          <p className="text-destructive" role="alert">
            {issue === 'taken'
              ? t('newWorkspace.naming.taken', 'This directory is in use. Choose another name.')
              : issue === 'directory'
                ? t(
                    'newWorkspace.naming.invalid',
                    'Enter a single valid folder name without a path.'
                  )
                : t('newWorkspace.naming.invalidBranch', 'Enter a valid Git branch name.')}
          </p>
        ) : preview ? (
          <p className="truncate font-mono text-muted-foreground" dir="ltr" title={preview.root}>
            {preview.root}
          </p>
        ) : (
          <p className="text-muted-foreground">
            {t('newWorkspace.naming.auto', 'Leave fields blank to use the workspace name.')}
          </p>
        )}
      </div>
    </div>
  )
}
