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
  const presets = member.sparsePresets ?? []
  const missingPreset =
    choice?.sparsePresetId && !presets.some((preset) => preset.id === choice.sparsePresetId)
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
      {!baseOnly &&
        choice &&
        choice.mode !== 'existing' &&
        (presets.length > 0 || missingPreset) && (
          <Select
            value={choice.sparsePresetId ? `preset:${choice.sparsePresetId}` : 'full'}
            onValueChange={(value) =>
              onChange({
                ...choice,
                sparsePresetId: value === 'full' ? undefined : value.slice('preset:'.length)
              })
            }
          >
            <SelectTrigger
              density="compact"
              size="xs"
              className="min-w-0 max-w-full"
              aria-invalid={!!missingPreset}
              aria-label={t(
                'newWorkspace.memberBaseBranches.checkoutPreset',
                'Checkout preset for {{name}}',
                { name }
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="full">
                {t('sparsePreset.fullCheckout', 'Full checkout')}
              </SelectItem>
              {missingPreset && (
                <SelectItem value={`preset:${choice.sparsePresetId}`} disabled>
                  {t('newWorkspace.memberBaseBranches.missingPreset', 'Preset unavailable')}
                </SelectItem>
              )}
              {presets.map((preset) => (
                <SelectItem key={preset.id} value={`preset:${preset.id}`}>
                  {preset.name}
                </SelectItem>
              ))}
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
