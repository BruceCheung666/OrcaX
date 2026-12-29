import { useState } from 'react'
import { BookMarked, ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type { Project, ProjectMember } from '#shared/project/project-types'
import { validWorkspaceBranch } from '#shared/workspace/naming/workspace-directory'
import {
  workspaceTemplateIssue,
  type WorkspaceResourceChoice,
  type WorkspaceTemplate
} from '#shared/workspace/workspace'
import { setComposerWorkspacePlan } from '../../../lib/workspace/creation/composer-member-base-branches-draft'

export function WorkspaceTemplates({
  form,
  project,
  hostId,
  resources,
  choices
}: {
  form: string | null
  project: Project
  hostId: ExecutionHostId
  resources: ProjectMember[]
  choices: WorkspaceResourceChoice[]
}): React.JSX.Element {
  const t = useTranslate()
  const [name, setName] = useState<string | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const templates = project.config?.workspaceTemplates ?? []
  const members = new Map(resources.map((entry) => [entry.id, entry]))
  const valid = (entries: WorkspaceTemplate['resources']) =>
    !workspaceTemplateIssue(members, entries) &&
    entries.every(
      (entry) => entry.mode !== 'existing-branch' || validWorkspaceBranch(entry.branch ?? '')
    )
  const apply = (entries: WorkspaceTemplate['resources']) =>
    setComposerWorkspacePlan(form, project.id, entries)
  const templateName = name?.trim() ?? ''
  const canSave =
    !!templateName && valid(choices) && !templates.some((entry) => entry.name === templateName)
  const save = async (): Promise<void> => {
    if (saving || (!removing && !canSave)) {
      return
    }
    const next = removing
      ? templates.filter((entry) => entry.name !== removing)
      : [
          ...templates,
          {
            name: templateName,
            resources: choices.map(({ resourceId, mode, baseRef, branch, sparsePresetId }) => ({
              resourceId,
              mode,
              ...(mode === 'existing-branch' ? { branch } : {}),
              sparsePresetId,
              baseRef
            }))
          }
        ]
    setSaving(true)
    const ok = await appStoreActions.updateProject(
      project.id,
      { config: { ...project.config, workspaceTemplates: next } },
      hostId
    )
    setSaving(false)
    if (!ok) {
      toast.error(
        t('settings.project.members.saveFailed', 'Could not save project members. Try again.')
      )
      return
    }
    setRemoving(null)
    setName(null)
  }
  if (name !== null || removing !== null) {
    const label = t('newWorkspace.memberBaseBranches.templateName', 'Template name')
    return (
      <div className="space-y-1.5">
        <div className="flex min-w-0 items-center gap-1">
          {removing ? (
            <span className="min-w-0 flex-1 truncate text-xs font-medium">{removing}</span>
          ) : (
            <Input
              density="compact"
              maxLength={64}
              value={name ?? ''}
              placeholder={label}
              aria-label={label}
              disabled={saving}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  event.stopPropagation()
                }
              }}
            />
          )}
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={saving}
            onClick={() => {
              setName(null)
              setRemoving(null)
            }}
          >
            {t('common.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={removing ? 'destructive' : 'default'}
            disabled={saving || (!removing && !canSave)}
            onClick={() => void save()}
          >
            {removing ? t('common.delete', 'Delete') : t('common.save', 'Save')}
          </Button>
        </div>
        {!removing && (
          <p className="text-2xs text-muted-foreground">
            {t(
              'newWorkspace.memberBaseBranches.templateHint',
              'Saves resources, modes, base branches and sparse checkout presets. New branch names are set each time.'
            )}
          </p>
        )}
      </div>
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-1">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="xs">
            <BookMarked className="size-3.5" />
            {t('newWorkspace.memberBaseBranches.templates', 'Templates')}
            <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem
            onSelect={() => apply(resources.map((entry) => ({ resourceId: entry.id })))}
          >
            {t('newWorkspace.memberBaseBranches.all', 'All resources')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => apply([])}>
            {t('newWorkspace.memberBaseBranches.none', 'Empty workspace')}
          </DropdownMenuItem>
          {templates.length > 0 && (
            <>
              <DropdownMenuSeparator />
              {templates.map((entry) => {
                const issue = workspaceTemplateIssue(members, entry.resources)
                return (
                  <DropdownMenuItem
                    disabled={!!issue}
                    key={entry.name}
                    onSelect={() => apply(entry.resources)}
                  >
                    <span className="max-w-56 truncate">{entry.name}</span>
                    {issue === 'preset' && (
                      <span className="text-xs text-muted-foreground">
                        {t('newWorkspace.memberBaseBranches.missingPreset', 'Preset unavailable')}
                      </span>
                    )}
                  </DropdownMenuItem>
                )
              })}
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>{t('common.delete', 'Delete')}</DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {templates.map((entry) => (
                    <DropdownMenuItem key={entry.name} onSelect={() => setRemoving(entry.name)}>
                      <span className="max-w-56 truncate">{entry.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={templates.length >= 32 || !valid(choices)}
        onClick={() => setName('')}
      >
        {t('newWorkspace.memberBaseBranches.saveTemplate', 'Save as template')}
      </Button>
    </div>
  )
}
