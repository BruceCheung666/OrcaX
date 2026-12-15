import type { Worktree } from '../../../../../../shared/worktree/types'
import { WorkspaceGitMemberPanel } from './WorkspaceGitMemberPanel'
import { useCallback, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { AlertTriangle } from 'lucide-react'
import { WorkspaceBatchActions } from './WorkspaceBatchActions'
import { workspaceSyncTarget } from '../../../../../../shared/project/source-control/workspace-git-sync'
import { runWorkspaceBatch } from './workspace-batch-action'
import type { TaskFolderMemberCheckout } from '../../../../../../shared/project/task-folder/task-folder-types'
import type { MultiRepoRepositoryStatus } from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { TaskFolderPrStatusBadge } from './TaskFolderPrStatusBadge'
import { TaskFolderRepoCard } from './TaskFolderRepoCard'
import { TaskFolderRepoFilterBar } from './TaskFolderRepoFilterBar'
import { TaskFolderStatusError } from './TaskFolderStatusError'
import { useTaskFolderStatus } from './use-task-folder-status'
import {
  type WorkspaceBatchAction,
  canPublishMember,
  taskFolderReviewSession,
  taskFolderReviewPlan
} from './task-folder-review-session'
import { useSourceControlSectionActive } from './worktree-scope'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'

type TaskFolderUnifiedSourceControlProps = {
  workspace?: Worktree
  route: TaskFolderSourceControlRoute
  taskFolderId?: string
  taskFolderRoot: string
  members: readonly TaskFolderMemberCheckout[]
  anchorCheckoutPath: string
  anchorContent: React.ReactNode
}

export function TaskFolderUnifiedSourceControl({
  workspace,
  route,
  taskFolderId,
  taskFolderRoot,
  members,
  anchorCheckoutPath,
  anchorContent
}: TaskFolderUnifiedSourceControlProps): React.JSX.Element {
  const t = useTranslate()
  const session = useMemo(
    () => taskFolderReviewSession(route, taskFolderId ?? taskFolderRoot),
    [route, taskFolderId, taskFolderRoot]
  )
  const { scope: savedScope, drafts, excluded, omitted, running } = useStore(session)
  const scope = members.some(
    (member) => member.kind === 'git' && member.checkoutPath === savedScope
  )
    ? savedScope
    : 'all'
  const [diffRefresh, setDiffRefresh] = useState(0)
  const active = useSourceControlSectionActive()
  const { snapshot, failure, loadStatus, refreshing } = useTaskFolderStatus(
    route,
    taskFolderRoot,
    members,
    active && !running
  )
  const {
    repositories,
    batch,
    targets,
    stagedOnly,
    plan,
    fileCount,
    legacy,
    warning,
    fingerprint
  } = useMemo(
    () => taskFolderReviewPlan(members, snapshot, { scope, excluded, omitted }, t),
    [members, snapshot, scope, excluded, omitted, t]
  )
  const member =
    !batch && snapshot?.memberGit && !failure && !targets[0]?.error
      ? members.find(
          (entry) =>
            entry.kind === 'git' &&
            entry.checkoutPath === scope &&
            entry.memberId === targets[0]?.memberId
        )
      : undefined
  const blocked = Boolean(running || failure || !snapshot || refreshing || legacy)
  const draft = drafts[scope]
  const message = draft?.message ?? ''
  const needsReview = Boolean(snapshot && message && draft.reviewed !== fingerprint)
  const [pendingDiffs, setPendingDiffs] = useState<Record<string, string>>({})
  const onDiffPending = useCallback((root: string, file: string, pending: boolean) => {
    setPendingDiffs((prev) => {
      const next = { ...prev }
      if (pending) {
        next[root] = file
      } else {
        delete next[root]
      }
      return next
    })
  }, [])
  const previewPending = plan.some(({ repo, paths }) => paths.includes(pendingDiffs[repo.rootPath]))
  const commitDisabled =
    previewPending || blocked || !!warning || needsReview || !message.trim() || !plan.length
  const pushTargets = targets.filter(canPublishMember)
  const pushDisabled =
    blocked || !!warning || !pushTargets.length || pushTargets.length !== targets.length
  const commitPlaceholder = t('sourceControl.multiRepo.commitPlaceholder', 'Commit message')
  const reviewedDraft = message ? draft.reviewed : fingerprint
  const updateMessage = (value: string, reviewed = reviewedDraft): void =>
    session.setState((prev) => ({
      drafts: { ...prev.drafts, [scope]: { message: value, reviewed } }
    }))
  const togglePath = (root: string, path: string): void =>
    session.setState((prev) => {
      const paths = new Set(prev.omitted[root])
      if (!paths.delete(path)) {
        paths.add(path)
      }
      return { omitted: { ...prev.omitted, [root]: paths } }
    })

  function selectRepository(next: string) {
    session.setState({ scope: next })
    loadStatus()
  }

  const supportsSync = batch && snapshot?.memberGit === true
  const syncDisabled = !supportsSync || pushDisabled || !targets.every(workspaceSyncTarget)
  const run = async (
    action: WorkspaceBatchAction,
    single?: MultiRepoRepositoryStatus
  ): Promise<void> => {
    if (blocked || session.getState().running) {
      return
    }
    const disabled =
      action === 'commit' ? commitDisabled : action === 'sync' ? syncDisabled : pushDisabled
    if (single ? !canPublishMember(single) : disabled) {
      return
    }
    const jobs =
      action === 'commit'
        ? plan
        : (single ? [single] : pushTargets).map((repo) => ({ repo, paths: [] }))
    session.setState({ running: action })
    const success = await runWorkspaceBatch(
      { action, route, jobs, message, stagedOnly },
      t
    ).finally(() => session.setState({ running: null }))
    if (action === 'commit' && success) {
      updateMessage('')
    }
  }

  if (anchorContent && failure && snapshot === null) {
    return (
      <>
        <TaskFolderStatusError route={route} failure={failure} inline />
        <Button
          variant="link"
          size="xs-tight"
          className="self-start mx-2"
          disabled={refreshing}
          onClick={loadStatus}
        >
          {t('sourceControl.multiRepo.refresh', 'Refresh repositories')}
        </Button>
        {anchorContent}
      </>
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col @container">
      <TaskFolderRepoFilterBar
        repositories={repositories}
        totalChanges={snapshot?.totalChangedFiles ?? 0}
        selectedRepoRoot={scope}
        onSelectRepoRoot={selectRepository}
        disabled={!!running}
        onRefresh={() => {
          setDiffRefresh((current) => current + 1)
          loadStatus()
        }}
        refreshing={refreshing || !!running}
        rightSlot={
          batch && (
            <TaskFolderPrStatusBadge
              route={route}
              repositories={repositories}
              members={members}
              onPushAndPr={
                blocked
                  ? undefined
                  : (root) => {
                      const repo = repositories.find((item) => item.rootPath === root)
                      if (repo) {
                        void run('publish', repo)
                      }
                    }
              }
            />
          )
        }
      />
      {failure ? <TaskFolderStatusError route={route} failure={failure} /> : null}
      {!snapshot ? (
        !failure && (
          <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
            {t('sourceControl.multiRepo.loadingOverview', 'Checking repositories…')}
          </p>
        )
      ) : scope === anchorCheckoutPath && targets.length > 0 && !targets[0]?.error ? (
        <div className="min-h-0 flex-1">{anchorContent}</div>
      ) : member && workspace ? (
        <div className="min-h-0 flex-1">
          <WorkspaceGitMemberPanel
            workspace={workspace}
            member={member}
            refreshTick={diffRefresh}
          />
        </div>
      ) : (
        <div className="flex-1 overflow-auto scrollbar-sleek">
          <div className="space-y-2 border-b border-border/60 px-3 py-2.5">
            <Input
              density="compact"
              value={message}
              onChange={(event) => updateMessage(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === 'Enter' &&
                  !event.shiftKey &&
                  !event.altKey &&
                  !event.repeat &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault()
                  void run('commit')
                }
              }}
              aria-label={commitPlaceholder}
              placeholder={commitPlaceholder}
              disabled={!!running || !!failure || !snapshot}
            />
            <WorkspaceBatchActions
              running={running}
              commitDisabled={commitDisabled}
              syncDisabled={syncDisabled}
              pushDisabled={pushDisabled}
              batch={batch}
              supportsSync={supportsSync}
              commitCount={plan.length}
              repoCount={targets.length}
              onRun={(action) => void run(action)}
            />
            {warning ? (
              <div
                role="status"
                className="flex items-start gap-1.5 rounded-md bg-status-warning-background p-2 text-2xs text-foreground"
              >
                <AlertTriangle className="size-3.5 shrink-0 text-status-warning" />
                {warning}
              </div>
            ) : null}
            {needsReview && !warning && (
              <div
                role="status"
                className="space-y-1 rounded-md bg-status-warning-background p-2 text-2xs text-foreground"
              >
                <p>
                  {t(
                    'sourceControl.multiRepo.changedDraft',
                    'The files or branches changed. Review the selection before committing.'
                  )}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs-tight"
                  disabled={blocked || previewPending}
                  onClick={() => updateMessage(message, fingerprint)}
                >
                  {t('sourceControl.multiRepo.reviewed', 'Confirm selection')}
                </Button>
              </div>
            )}
            {snapshot && (
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-2xs text-muted-foreground tabular-nums">
                <span>
                  {stagedOnly
                    ? t('sourceControl.multiRepo.stagedCount', '{{count}} staged only', {
                        count: fileCount
                      })
                    : t('sourceControl.multiRepo.selectedCount', '{{count}} files selected', {
                        count: fileCount,
                        defaultValue_one: '1 file selected'
                      })}
                </span>
                {batch && (
                  <span className="flex items-center gap-1.5">
                    {t(
                      'sourceControl.multiRepo.includedSummary',
                      '{{included}} of {{total}} repos included',
                      { included: targets.length, total: repositories.length }
                    )}
                    {targets.length < repositories.length && (
                      <Button
                        variant="link"
                        size="xs-tight"
                        className="h-auto"
                        disabled={!!running}
                        onClick={() => session.setState({ excluded: {} })}
                      >
                        {t('sourceControl.multiRepo.includeAll', 'Include all')}
                      </Button>
                    )}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="divide-y divide-border/60">
            {(batch ? repositories : targets).map((repo) => (
              <TaskFolderRepoCard
                key={repo.rootPath}
                route={route}
                repo={repo}
                showIncludeToggle={batch}
                onOpenRepo={
                  batch && !repo.error ? () => selectRepository(repo.rootPath) : undefined
                }
                included={!batch || !excluded[repo.rootPath]}
                onToggleInclude={() =>
                  session.setState((prev) => ({
                    excluded: { ...prev.excluded, [repo.rootPath]: !prev.excluded[repo.rootPath] }
                  }))
                }
                defaultExpanded={!batch || repo.changes.length > 0 || !!repo.error}
                pushDisabled={blocked || !canPublishMember(repo)}
                onDiffPending={onDiffPending}
                onPushAndPr={() => void run('publish', repo)}
                diffRefresh={diffRefresh}
                selectionDisabled={!!running}
                stagedOnly={stagedOnly}
                omitted={omitted[repo.rootPath]}
                onTogglePath={(path) => togglePath(repo.rootPath, path)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
