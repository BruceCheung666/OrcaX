import { useState } from 'react'
import { toast } from 'sonner'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isProjectDirectoryInput } from '../../../../../../shared/workspace/naming/workspace-directory'
import { ProjectDirectoryField } from '@/components/new-workspace/branch-selection/ProjectDirectoryField'
import { useWorkspaceNamePreview } from '@/components/new-workspace/branch-selection/use-workspace-name-preview'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { appStoreActions } from '@/store/actions'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { projectDirectoryEntry } from '../repository-search'

export function ProjectWorkspaceDirectorySetting({
  repo,
  hostId,
  forceVisible
}: {
  repo: Repo
  hostId: ExecutionHostId
  forceVisible: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const current = repo.worktreeBasePath ?? repo.path
  const directory = draft ?? current
  const dirty = directory !== current
  const original = directory === repo.path
  const invalid = dirty && !original && !!directory && !isProjectDirectoryInput(directory)
  const preview = useWorkspaceNamePreview(
    dirty && !invalid && !original && directory ? hostId : undefined,
    repo.displayName,
    directory
  )
  const target = ipcOrRuntimeTargetForHostId(hostId)
  if (!target) {
    return null
  }
  const disabled = busy || !dirty || invalid || !directory || !!preview?.taken
  const submit = async (): Promise<void> => {
    if (disabled) {
      return
    }
    setBusy(true)
    await runWithFinally(
      async () => {
        try {
          await callRuntimeRpc(target, 'project.setDirectory', {
            projectId: repo.workspaceProjectId,
            directory
          })
          await appStoreActions.fetchReposForAllHosts()
          setDraft(null)
        } catch (error) {
          toast.error(error instanceof Error ? error.message : String(error))
        }
      },
      () => setBusy(false)
    )
  }
  const entry = projectDirectoryEntry(repo, t)
  return (
    <SearchableSetting {...entry} className="space-y-2 py-3" forceVisible={forceVisible}>
      <ProjectDirectoryField
        directory={directory}
        invalid={invalid}
        busy={busy}
        preview={preview}
        onChange={setDraft}
        submit={submit}
        action={
          <Button type="button" size="sm" disabled={disabled} onClick={() => void submit()}>
            {t('common.save', 'Save')}
          </Button>
        }
      />
      <p className="text-xs text-muted-foreground">{entry.description}</p>
    </SearchableSetting>
  )
}
