import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { SkillLists, LibraryStatus } from './SkillRows'
import { SkillSearch } from './SkillSearch'
import { skillLibraryTarget, useSkillLibrary } from './use-skill-library'

export function WorkspaceSkillsDialog({
  workspaceId,
  instanceId,
  hostId,
  name,
  onClose
}: {
  workspaceId: string
  instanceId?: string
  hostId?: ExecutionHostId | null
  name: string
  onClose: () => void
}) {
  const t = useTranslate()
  const library = useSkillLibrary(skillLibraryTarget(hostId), {
    kind: 'workspace',
    workspaceId,
    instanceId
  })
  const { view, saving, error } = library
  const [draft, setDraft] = useState<string[]>()
  const [query, setQuery] = useState('')
  const selected = draft ?? view?.selected
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) {
          onClose()
        }
      }}
    >
      <DialogContent size="list" busy={saving}>
        <DialogHeader>
          <DialogTitle>{t('skillLibrary.manageTitle', 'Skills in {{name}}', { name })}</DialogTitle>
          <DialogDescription>
            {t(
              'skillLibrary.workspaceHelp',
              'Changes apply to new and restarted native chats in this workspace. Running chats keep their skills.'
            )}
          </DialogDescription>
        </DialogHeader>
        <SkillSearch query={query} onChange={setQuery} includeProviders />
        <div className="scrollbar-sleek max-h-[60vh] min-w-0 space-y-6 overflow-y-auto">
          {(!view || error) && (
            <LibraryStatus
              error={error}
              onRetry={() => {
                setDraft(undefined)
                library.reload()
              }}
            />
          )}
          {view && (
            <SkillLists
              view={view}
              workspace
              selected={selected}
              onSelection={setDraft}
              busy={saving}
              query={query}
              libraryTitle={t('skillLibrary.title', 'OrcaX skill library')}
              libraryAction={
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={saving || !view.entries.length}
                  onClick={() => setDraft(view.defaults)}
                >
                  {t('skillLibrary.reset', 'Restore project defaults')}
                </Button>
              }
            />
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            {t('skillLibrary.cancel', 'Cancel')}
          </Button>
          <Button
            disabled={saving || !selected}
            onClick={async () => {
              if (selected && (await library.save(selected))) {
                onClose()
              }
            }}
          >
            {t('skillLibrary.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
