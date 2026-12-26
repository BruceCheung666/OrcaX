import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import type { LibraryScope } from '../../../../../../shared/skills/library/skill-library'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { ComposerCardProps } from '@/hooks/useComposerState'
import { changeSkill, useSkillLibrary, skillLibraryTarget } from './use-skill-library'
import { NoSkillMatches, SkillSearch, skillNameMatcher } from './SkillSearch'

function ComposerSkills({
  target,
  scope,
  value,
  onChange
}: {
  target: RuntimeClientTarget
  scope: LibraryScope
  value?: string[]
  onChange: (ids?: string[]) => void
}) {
  const t = useTranslate()
  const { view, error, reload, support } = useSkillLibrary(target, scope)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  if (support === 'unsupported' || (!error && !view?.entries.length)) {
    return null
  }
  if (error || !view) {
    return (
      <Button size="xs" variant="ghost" className="justify-start" title={error} onClick={reload}>
        {t('skillLibrary.retrySkills', 'Retry loading skills')}
      </Button>
    )
  }
  const selected = value ?? view.defaults
  const matches = skillNameMatcher(query)
  const entries = view.entries.filter((entry) => matches(entry.name))
  return (
    <div className="grid min-h-[38px] grid-cols-[76px_minmax(0,1fr)] items-center gap-2 border-b border-border py-1 @[380px]:grid-cols-[96px_minmax(0,1fr)] @[380px]:gap-2.5">
      <span className="self-start pt-1.5 text-xs font-medium text-muted-foreground">
        {t('skillLibrary.skills', 'Skills')}
      </span>
      <div className="min-w-0">
        <button
          type="button"
          aria-expanded={open}
          className="flex min-h-7 w-full items-center gap-1 rounded-md text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setOpen(!open)}
        >
          {value
            ? t('skillLibrary.selected', '{{count}} selected', { count: selected.length })
            : t('skillLibrary.inherited', 'Project defaults ({{count}})', {
                count: selected.length
              })}
          <ChevronDown className={cn('size-3.5 text-muted-foreground', open && 'rotate-180')} />
        </button>
        {open && (
          <div className="space-y-1 pb-1">
            <SkillSearch query={query} onChange={setQuery} />
            <div className="scrollbar-sleek max-h-44 overflow-y-auto">
              {!entries.length && <NoSkillMatches />}
              {entries.map((entry) => (
                <label
                  key={entry.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 text-xs hover:bg-accent"
                >
                  <Checkbox
                    size="sm"
                    checked={selected.includes(entry.id)}
                    onCheckedChange={(checked) =>
                      onChange(changeSkill(selected, entry.id, checked === true))
                    }
                  />
                  <span className="truncate" title={entry.description}>
                    {entry.name}
                  </span>
                </label>
              ))}
            </div>
            {value && (
              <Button type="button" variant="ghost" size="xs" onClick={() => onChange()}>
                {t('skillLibrary.reset', 'Restore project defaults')}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export function useComposerSkills(cardProps: ComposerCardProps) {
  const selectedProject = cardProps.projectOptions.find(
    (option) => option.id === cardProps.selectedProjectId
  )
  const skillTarget =
    cardProps.selectedRepoConnectionId || cardProps.selectedEphemeralVmRecipeId
      ? null
      : skillLibraryTarget(
          cardProps.agentRows?.target.workspace.executionHostId ??
            cardProps.selectedRepoExecutionHostId
        )
  const skillScope =
    selectedProject?.kind === 'project-group'
      ? { kind: 'group' as const, groupId: selectedProject.projectGroupId, selectionOnly: true }
      : cardProps.repoId
        ? { kind: 'project' as const, repoId: cardProps.repoId, selectionOnly: true }
        : null
  const skillKey = JSON.stringify([skillTarget, skillScope])
  const [skillDraft, setSkillDraft] = useState<{ key: string; ids?: string[] }>()
  const librarySkillIds = skillTarget && skillDraft?.key === skillKey ? skillDraft.ids : undefined

  const skillSelection =
    skillTarget && skillScope ? (
      <ComposerSkills
        key={skillKey}
        scope={skillScope}
        target={skillTarget}
        value={librarySkillIds}
        onChange={(ids) => setSkillDraft({ key: skillKey, ids })}
      />
    ) : null

  return { skillSelection, librarySkillIds }
}
