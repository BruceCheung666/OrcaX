import { ArrowRight } from 'lucide-react'
import { validWorkspaceBranch } from '../../../../../shared/workspace/naming/workspace-directory'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { ProjectMember } from '../../../../../shared/project/project-types'
import type { WorkspaceResourceChoice } from '../../../../../shared/workspace/workspace'

function defaultPlaceholderForMember(member: ProjectMember, defaultLabel: string): string {
  if (member.defaultBaseBranch) {
    return member.defaultRemote && !member.defaultBaseBranch.includes('/')
      ? `${member.defaultRemote}/${member.defaultBaseBranch}`
      : member.defaultBaseBranch
  }
  return member.defaultRemote ? `${member.defaultRemote}/HEAD` : defaultLabel
}

export function WorkspaceResourceFields({
  member,
  choice,
  onChange,
  branchPlaceholder,
  baseOnly = false
}: {
  member: ProjectMember
  choice?: WorkspaceResourceChoice
  onChange: (next: WorkspaceResourceChoice) => void
  branchPlaceholder?: string
  baseOnly?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const name = member.displayName
  if (member.kind === 'folder') {
    return (
      <span className="text-2xs text-muted-foreground">
        {t('newWorkspace.memberBaseBranches.shared', 'Shared folder')}
      </span>
    )
  }
  const baseLabel = t(
    'newWorkspace.memberBaseBranches.memberInputAria',
    'Base branch for {{name}}',
    { name }
  )
  const branchLabel = t('newWorkspace.memberBaseBranches.branchAria', 'New branch for {{name}}', {
    name
  })
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {member.repoId && !baseOnly && (
        <Select
          disabled={!choice}
          value={choice?.mode ?? 'worktree'}
          onValueChange={(value) => {
            if (!choice) {
              return
            }
            onChange({
              resourceId: member.id,
              mode: value === 'existing' ? 'existing' : 'worktree'
            })
          }}
        >
          <SelectTrigger
            density="compact"
            size="xs"
            aria-label={t('newWorkspace.memberBaseBranches.mode', 'Checkout for {{name}}', {
              name
            })}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="worktree">
              {t('newWorkspace.memberBaseBranches.isolated', 'New worktree')}
            </SelectItem>
            <SelectItem value="existing">
              {t('newWorkspace.memberBaseBranches.existing', 'Existing checkout')}
            </SelectItem>
          </SelectContent>
        </Select>
      )}
      {choice?.mode === 'existing' ? (
        <span className="min-w-0 flex-1 basis-28 text-2xs text-muted-foreground">
          {t(
            'newWorkspace.memberBaseBranches.sharedWrites',
            'Edits also change the original checkout.'
          )}
        </span>
      ) : (
        <div className="flex min-w-0 flex-1 basis-52 items-center gap-1.5">
          <Input
            type="text"
            density="compact"
            variant="code"
            disabled={!choice}
            spellCheck={false}
            value={choice?.baseRef ?? ''}
            onChange={(event) =>
              choice && onChange({ ...choice, baseRef: event.target.value.trim() || undefined })
            }
            placeholder={defaultPlaceholderForMember(
              member,
              t('newWorkspace.memberBaseBranches.base', 'Base branch')
            )}
            className="min-w-0 flex-1"
            aria-label={baseLabel}
            title={baseLabel}
          />
          {!baseOnly && (
            <>
              <ArrowRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <Input
                type="text"
                density="compact"
                variant="code"
                disabled={!choice}
                spellCheck={false}
                value={choice?.branch ?? ''}
                onChange={(event) =>
                  choice && onChange({ ...choice, branch: event.target.value.trim() || undefined })
                }
                placeholder={
                  branchPlaceholder || t('newWorkspace.memberBaseBranches.newBranch', 'New branch')
                }
                className="min-w-0 flex-[1.5]"
                aria-label={branchLabel}
                aria-invalid={!!choice?.branch && !validWorkspaceBranch(choice.branch)}
                title={branchLabel}
                maxLength={256}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}
