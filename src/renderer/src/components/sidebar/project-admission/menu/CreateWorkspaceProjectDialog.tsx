import { useState } from 'react'
import { Folder, GitBranch } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ProjectDirectoryField } from '@/components/new-workspace/branch-selection/ProjectDirectoryField'
import { useWorkspaceNamePreview } from '@/components/new-workspace/branch-selection/use-workspace-name-preview'
import { isProjectDirectoryInput } from '../../../../../../shared/workspace/naming/workspace-directory'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import {
  getRepoExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'

export default function CreateWorkspaceProjectDialog({
  hostId,
  onClose
}: {
  hostId: ExecutionHostId
  onClose: () => void
}): React.JSX.Element | null {
  const t = useTranslate()
  const repos = useAppStoreKey('repos').filter(
    (repo) => !repo.workspaceProjectId && getRepoExecutionHostId(repo) === hostId
  )
  const [name, setName] = useState('')
  const [directory, setDirectory] = useState('')
  const preview = useWorkspaceNamePreview(hostId, name, directory)
  const invalid = !!directory && !isProjectDirectoryInput(directory)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const disabled = busy || !name.trim() || invalid || !!preview?.taken
  const [error, setError] = useState<string>()
  const target = ipcOrRuntimeTargetForHostId(hostId)
  if (!target) {
    return null
  }
  const submit = async (): Promise<void> => {
    if (disabled) {
      return
    }
    setBusy(true)
    setError(undefined)
    try {
      await callRuntimeRpc(target, 'project.create', {
        name: name.trim(),
        repoIds: selected,
        directory: directory || undefined
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
      return
    }
    onClose()
    void appStoreActions
      .fetchReposForAllHosts()
      .catch((err: unknown) => toast.error(err instanceof Error ? err.message : String(err)))
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" busy={busy} phoneSheet scrollable>
        <DialogHeader>
          <DialogTitle>
            {t('newWorkspace.memberBaseBranches.projectTitle', 'Create standalone project')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'newWorkspace.memberBaseBranches.projectDescription',
              'Choose repositories and folders on this host, or start empty. Each workspace can use a different selection.'
            )}
          </DialogDescription>
        </DialogHeader>
        <Input
          placeholder={t('newWorkspace.memberBaseBranches.projectName', 'Project name')}
          aria-label={t('newWorkspace.memberBaseBranches.projectName', 'Project name')}
          disabled={busy}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void submit()
            }
          }}
        />
        <ProjectDirectoryField
          directory={directory}
          invalid={invalid}
          busy={busy}
          preview={preview}
          onChange={(value) => {
            setDirectory(value)
            setError(undefined)
          }}
          submit={submit}
        />
        {repos.length > 0 && (
          <div className="max-h-56 overflow-y-auto rounded-lg border border-border p-1 scrollbar-sleek">
            {repos.map((repo) => {
              const Icon = isFolderRepo(repo) ? Folder : GitBranch
              return (
                <label
                  key={repo.id}
                  className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                >
                  <Checkbox
                    disabled={busy}
                    checked={selected.includes(repo.id)}
                    onCheckedChange={(checked) =>
                      setSelected((current) =>
                        checked === true
                          ? [...current, repo.id]
                          : current.filter((id) => id !== repo.id)
                      )
                    }
                  />
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-medium">{repo.displayName}</span>
                    <span
                      className="block truncate text-2xs text-muted-foreground"
                      title={repo.path}
                    >
                      {repo.path}
                    </span>
                  </span>
                </label>
              )
            })}
          </div>
        )}
        {error && <DialogError>{error}</DialogError>}
        <DialogFooter>
          <DialogCancel />
          <Button size="sm" disabled={disabled} onClick={() => void submit()}>
            {t('newWorkspace.memberBaseBranches.projectSubmit', 'Create project')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
