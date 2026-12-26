import { useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { LibraryScope } from '../../../../../../shared/skills/library/skill-library'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { SkillLists, LibraryStatus } from './SkillRows'
import { SkillSearch } from './SkillSearch'
import { SkillLibraryDialog, type LibraryAction } from './SkillLibraryDialog'
import { useSkillLibrary } from './use-skill-library'

export function SkillSettings({
  target,
  scope
}: {
  target: RuntimeClientTarget | null
  scope: Extract<LibraryScope, { kind: 'global' | 'project' | 'group' }>
}) {
  const t = useTranslate()
  const library = useSkillLibrary(target, scope)
  const { view, error, saving, reload } = library
  const [action, setAction] = useState<LibraryAction>()
  const [query, setQuery] = useState('')
  const global = scope.kind === 'global'
  const refresh = t('skillLibrary.refresh', 'Refresh skills')
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2">
        <SkillSearch query={query} onChange={setQuery} includeProviders />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={refresh}
          title={refresh}
          disabled={saving}
          onClick={reload}
        >
          <RefreshCw className="size-3.5" />
        </Button>
        {global && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAction({ kind: 'import' })}
            disabled={!view}
          >
            <Plus className="size-3.5" />
            {t('skillLibrary.import', 'Import skills')}
          </Button>
        )}
      </div>
      {(!view || error) && <LibraryStatus error={error} onRetry={reload} />}
      {view && (
        <div className="space-y-8">
          <SkillLists
            query={query}
            libraryTitle={
              global
                ? t('skillLibrary.title', 'OrcaX skill library')
                : t('skillLibrary.defaults', 'Default skills for new workspaces')
            }
            libraryDescription={
              global
                ? t(
                    'skillLibrary.libraryHelp',
                    'Imported copies stay on this host. Enable them per workspace and update them here.'
                  )
                : t(
                    'skillLibrary.defaultsHelp',
                    'Changes are saved immediately. Existing workspaces keep their current selection.'
                  )
            }
            view={view}
            selected={global ? undefined : view.selected}
            onSelection={global ? undefined : (ids) => void library.save(ids)}
            busy={saving}
            actions={(entry) => (
              <span className="flex shrink-0 items-center gap-1">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setAction({ kind: 'update', entry })}
                >
                  {t('skillLibrary.update', 'Update')}
                </Button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  title={t('skillLibrary.remove', 'Remove')}
                  aria-label={t('skillLibrary.removeTitle', 'Remove {{name}}?', {
                    name: entry.name
                  })}
                  onClick={() => setAction({ kind: 'remove', entry })}
                >
                  <Trash2 className="size-3.5 text-muted-foreground" />
                </Button>
              </span>
            )}
          />
        </div>
      )}
      {view && target && action && global && (
        <SkillLibraryDialog
          view={view}
          target={target}
          action={action}
          onClose={() => setAction(undefined)}
          onDone={() => {
            setAction(undefined)
            reload()
          }}
        />
      )}
    </div>
  )
}
