import { useState } from 'react'
import { ChevronDown, ChevronRight, Folder, GitBranch } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { WorkspaceResourceFields } from '@/components/new-workspace/branch-selection/WorkspaceResourceFields'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { ProjectMember } from '../../../../../../shared/project/project-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { workspaceNamingIssue } from '../../../../../../shared/workspace/naming/workspace-directory'
import {
  projectResources,
  type WorkspaceMemberChange,
  type WorkspaceResourceChoice
} from '../../../../../../shared/workspace/workspace'

type Props = { worktree: Worktree; repo: Repo; route: TaskFolderSourceControlRoute }
type Edit = { resource: ProjectMember; change: WorkspaceMemberChange & WorkspaceResourceChoice }

export function WorkspaceResources({ worktree, repo, route }: Props): React.JSX.Element | null {
  const t = useTranslate()
  const project = useAppStoreKey('projects', (projects) =>
    projects.find((entry) => entry.id === worktree.projectId)
  )
  const members = worktree.taskFolderMembers ?? []
  const failures = worktree.workspaceFailures ?? []
  const [expanded, setExpanded] = useState(
    !members.some((member) => member.kind === 'git') || failures.length > 0
  )
  const [editing, setEditing] = useState<Edit | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { workspaceId } = worktree
  if (!workspaceId) {
    return null
  }
  const catalog = project ? projectResources(project, repo) : []
  const resources = new Map(catalog.map((resource) => [resource.id, resource]))
  for (const member of members) {
    if (!resources.has(member.memberId)) {
      resources.set(member.memberId, {
        id: member.memberId,
        kind: member.kind,
        displayName: member.displayName
      })
    }
  }
  for (const failure of failures) {
    if (!resources.has(failure.resourceId)) {
      resources.set(failure.resourceId, {
        id: failure.resourceId,
        kind: failure.mode === 'shared' ? 'folder' : 'git',
        displayName: failure.resourceId
      })
    }
  }

  const actionLabel = (action: WorkspaceMemberChange['action']): string => {
    if (action === 'detach') {
      return t('newWorkspace.memberBaseBranches.detach', 'Remove')
    }
    if (action === 'retry') {
      return t('newWorkspace.memberBaseBranches.retry', 'Retry')
    }
    return t('newWorkspace.memberBaseBranches.attach', 'Add')
  }

  async function submit(change: WorkspaceMemberChange): Promise<void> {
    setBusy(true)
    setError(undefined)
    await runWithFinally(
      async () => {
        try {
          const result = await callRuntimeRpc<{ warning?: string }>(
            route.target,
            'workspace.changeMember',
            change.action === 'retry'
              ? {
                  ...change,
                  branch: change.branch ?? null,
                  baseRef: change.baseRef ?? null,
                  ...(failures.some(
                    (failure) => failure.resourceId === change.resourceId && failure.sparsePresetId
                  )
                    ? { sparsePresetId: change.sparsePresetId ?? null }
                    : {})
                }
              : change,
            { timeoutMs: 120_000 }
          )
          if (result.warning) {
            toast.warning(result.warning)
          }
          setEditing(null)
          await appStoreActions.fetchWorktrees(repo.id, {
            executionHostId: route.hostId ?? undefined,
            forceFresh: true
          })
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
      },
      () => setBusy(false)
    )
  }

  const detaching = editing?.change.action === 'detach'
  const removingCheckout =
    detaching &&
    members.some(
      (member) =>
        member.memberId === editing?.resource.id &&
        member.kind === 'git' &&
        member.mode !== 'existing'
    )
  return (
    <div className="shrink-0 border-b border-border">
      <Button
        variant="ghost"
        size="toolbar"
        className="w-full justify-start"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {t('newWorkspace.memberBaseBranches.resources', 'Resources')}
        <span className="ml-auto text-2xs tabular-nums text-muted-foreground">
          {t('newWorkspace.memberBaseBranches.selected', '{{count}} of {{total}}', {
            count: members.length,
            total: resources.size
          })}
        </span>
      </Button>
      {expanded && (
        <div className="space-y-1 px-2 pb-2">
          {Array.from(resources.values(), (resource) => {
            const member = members.find((entry) => entry.memberId === resource.id)
            const failure = failures.find((entry) => entry.resourceId === resource.id)
            const Icon = resource.kind === 'git' ? GitBranch : Folder
            const actions: WorkspaceMemberChange['action'][] = member
              ? ['detach']
              : failure
                ? ['retry', 'detach']
                : ['attach']
            return (
              <div key={resource.id}>
                <div className="flex items-center gap-1.5">
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div
                      className="truncate text-xs"
                      title={member?.checkoutPath ?? resource.sourcePath}
                    >
                      {resource.displayName}
                    </div>
                    {member && (
                      <div className="truncate text-2xs text-muted-foreground">
                        {member.mode === 'existing'
                          ? t('newWorkspace.memberBaseBranches.existing', 'Existing checkout')
                          : (member.branch ??
                            t('newWorkspace.memberBaseBranches.shared', 'Shared folder'))}
                      </div>
                    )}
                  </div>
                  {actions.map((action) => (
                    <Button
                      key={action}
                      variant="ghost"
                      size="toolbar"
                      disabled={busy || worktree.isArchived}
                      onClick={() => {
                        setError(undefined)
                        setEditing({
                          resource,
                          change: {
                            workspaceId,
                            resourceId: resource.id,
                            action,
                            mode: failure?.mode,
                            sparsePresetId: failure?.sparsePresetId,
                            baseRef: failure?.baseRef,
                            branch: failure?.branch
                          }
                        })
                      }}
                    >
                      {actionLabel(action)}
                    </Button>
                  ))}
                </div>
                {failure && (
                  <p className="break-words text-xs text-destructive">{failure.message}</p>
                )}
              </div>
            )
          })}
          {!resources.size && (
            <p className="text-xs text-muted-foreground">
              {t(
                'newWorkspace.memberBaseBranches.empty',
                'No repositories or shared folders selected.'
              )}
            </p>
          )}
        </div>
      )}
      {editing && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setEditing(null)
            }
          }}
        >
          <DialogContent size="confirm" surface="security" busy={busy} initialFocus="cancel">
            <DialogHeader>
              <DialogTitle>
                {actionLabel(editing.change.action)} {editing.resource.displayName}
              </DialogTitle>
              <DialogDescription>
                {detaching
                  ? removingCheckout
                    ? t(
                        'newWorkspace.memberBaseBranches.removeCheckout',
                        'Remove this worktree and keep the branch. Uncommitted changes will block removal.'
                      )
                    : t(
                        'newWorkspace.memberBaseBranches.removeLink',
                        'Remove this resource from the workspace. The original files will be kept.'
                      )
                  : t('newWorkspace.memberBaseBranches.addTo', 'Add this resource to {{name}}.', {
                      name: worktree.displayName
                    })}
              </DialogDescription>
            </DialogHeader>
            {!detaching && (
              <WorkspaceResourceFields
                member={editing.resource}
                choice={editing.change}
                onChange={(next) =>
                  setEditing({
                    ...editing,
                    change: { ...next, workspaceId, action: editing.change.action }
                  })
                }
              />
            )}
            {error && <DialogError>{error}</DialogError>}
            <DialogFooter>
              <DialogCancel />
              <Button
                size="sm"
                variant={detaching ? 'destructive' : 'default'}
                disabled={
                  busy || (!detaching && !!workspaceNamingIssue({ resources: [editing.change] }))
                }
                onClick={() => void submit(editing.change)}
              >
                {actionLabel(editing.change.action)}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
