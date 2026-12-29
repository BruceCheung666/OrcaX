import { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import {
  taskFolderSourceControlTarget,
  type TaskFolderSourceControlRoute
} from '@/runtime/source-control/git/runtime-task-folder-client'
import { requestTaskFolderReview } from '@/store/slices/hosted-review/task-folder-review'
import { gitLabPipelineToPRCheck } from '#shared/source-control/checks/gitlab/gitlab-pipeline-checks'
import type { HostedReviewForBranchOutcome } from '#shared/source-control/hosted-review/hosted-review-contracts'
import type { Worktree } from '#shared/worktree/types'
import type { WorkspaceMember } from '#shared/workspace/workspace'
import type { SourceControlScope } from '../../source-control/panel/worktree-scope'
import { useTaskFolderStatus } from '../../source-control/panel/use-task-folder-status'
import { ChecksList } from '../presentation/checks-list'

type Props = {
  workspace: Worktree
  owner: SourceControlScope
  member: WorkspaceMember
  visible: boolean
}

export function DiskMemberChecks(props: Props) {
  const t = useTranslate()
  const { workspace, owner } = props
  const hostId = owner.executionHostId
  const route = useMemo(() => {
    const target = taskFolderSourceControlTarget(hostId)
    return target ? { target, worktreeId: workspace.id, hostId } : null
  }, [hostId, workspace.id])
  return route ? (
    <VerifiedMemberChecks {...props} route={route} />
  ) : (
    <p className="px-3 py-2 text-xs text-muted-foreground">
      {t('sourceControl.multiRepo.unavailable', 'Unavailable')}
    </p>
  )
}

function VerifiedMemberChecks({
  workspace,
  member,
  owner,
  route,
  visible
}: Props & { route: TaskFolderSourceControlRoute }) {
  const t = useTranslate()
  const { snapshot, failure, refreshing, stale, refreshStatus } = useTaskFolderStatus(
    route,
    workspace.taskFolderRoot ?? workspace.path,
    member,
    false,
    undefined,
    visible
  )
  const status = snapshot?.repositories.find(
    (entry) =>
      entry.rootPath === member.checkoutPath &&
      (entry.memberId === undefined || entry.memberId === member.memberId)
  )
  const valid = !failure && !stale && !status?.error
  const branch = valid && status?.branch && status.branch !== 'HEAD' ? status.branch : null
  const head = status?.headOid
  const userRefresh = useRef(false)
  const key = JSON.stringify([member.memberId, member.sourcePath, branch, head])
  const [result, setResult] = useState<{ key: string; data?: HostedReviewForBranchOutcome }>()
  useEffect(() => {
    if (!visible || !branch || refreshing) {
      return
    }
    let cancelled = false
    let pending = false
    const read = async (force: boolean) => {
      if (pending) {
        return
      }
      pending = true
      const data = await requestTaskFolderReview(route, member.sourcePath, branch, {
        taskFolderMemberId: member.memberId,
        currentHeadOid: head,
        includeTaskFolderChecks: true,
        admissionTier: 'status',
        force,
        userRefresh: force
      }).catch(() => undefined)
      pending = false
      if (!cancelled) {
        setResult({ key, data })
      }
    }
    void read(userRefresh.current)
    userRefresh.current = false
    const stop = installWindowVisibilityInterval({
      run: () => void read(false),
      intervalMs: 60_000,
      slowWhileUnfocused: true
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [visible, branch, route, member.sourcePath, member.memberId, head, key, refreshing])

  const data = valid && result?.key === key ? result.data : undefined
  const review = data?.review
  const detail = data?.taskFolderChecks
  const error =
    failure || status?.error || (branch && result?.key === key && !data) || detail === null
  return (
    <div className="min-h-0 flex-1 overflow-y-auto scrollbar-sleek text-xs">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
          {branch ?? member.displayName}
        </span>
        <Button
          size="xs"
          variant="ghost"
          disabled={refreshing}
          onClick={() => {
            userRefresh.current = true
            refreshStatus()
          }}
        >
          <RefreshCw className="size-3" />
          {t('common.refresh', 'Refresh')}
        </Button>
      </div>
      {review && (
        <a
          href={review.url}
          onClick={openAppHttpLinkFromAnchor}
          className="flex items-start gap-1.5 break-words px-3 py-2 hover:underline"
        >
          <span className="min-w-0">
            {review.provider === 'gitlab'
              ? t('auto.components.TaskPage.a0544fb653', 'MR !{{value0}}', {
                  value0: review.number
                })
              : t('bots.items.link.pr', 'PR #{{number}}', { number: review.number })}{' '}
            · {review.title}
          </span>
          <ExternalLink className="size-3.5 shrink-0" />
        </a>
      )}
      {error ? (
        <p role="alert" className="px-3 py-2 text-destructive">
          {t('auto.components.PullRequestPage.e04c027d98', 'Failed to load check details.')}
        </p>
      ) : !snapshot || stale || (branch && result?.key !== key) ? (
        <LoadingSpinner className="mx-auto my-6 size-4" />
      ) : !review ? (
        <p className="px-3 py-2 text-muted-foreground">
          {t('checks.noMemberReview', 'No PR or MR found for this branch')}
        </p>
      ) : detail ? (
        <ChecksList
          checks={detail.checks}
          pipelineCheck={
            detail.pipeline
              ? gitLabPipelineToPRCheck(
                  detail.pipeline,
                  t('auto.components.GitLabItemDialog.02cbe2de44', 'Pipeline'),
                  review.headSha
                )
              : null
          }
          checksLoading={false}
          checkDetailsContextKey={key}
          worktreeId={owner.worktreeId}
        />
      ) : null}
    </div>
  )
}
