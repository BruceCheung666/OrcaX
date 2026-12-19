import {
  AlertCircle,
  ChevronRight,
  ExternalLink,
  GitBranch,
  GitMerge,
  GitPullRequest
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { getChecksLabel } from '@/components/task-page/task-page-checks-pill'
import { getCheckCountChips } from '@/components/github/pr-check-counts'
import { getProviderChecksOutcome } from '../../../../../../shared/source-control/checks/provider-check-summary'
import { gitLabPipelineToPRCheck } from '../../../../../../shared/source-control/checks/gitlab/gitlab-pipeline-checks'
import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { getRowSummary } from '../../hosted-review/folder-checks/parent-pr-checks-row-status'
import { ChecksList } from '../presentation/checks-list'
import { CHECK_COLOR, CHECK_ICON } from '../presentation/check-presentation'
import type { WorkspaceCheckRow } from './use-workspace-checks'

export function reviewReference(review: HostedReviewInfo) {
  return review.provider === 'gitlab' ? `MR !${review.number}` : `PR #${review.number}`
}

function reviewLabel(review: HostedReviewInfo, t: Translate) {
  const id = reviewReference(review)
  switch (review.state) {
    case 'draft':
      return `${id} · ${t('browser.newTab.state.draft', 'Draft')}`
    case 'merged':
      return `${id} · ${t('browser.newTab.state.merged', 'Merged')}`
    case 'closed':
      return `${id} · ${t('browser.newTab.state.closed', 'Closed')}`
    case 'open':
      return id
  }
}

function outcome(review: HostedReviewInfo) {
  return getProviderChecksOutcome(review.checksSummary, review.status)
}

function checkLabel(review: HostedReviewInfo, t: Translate) {
  if (
    review.checksSummary &&
    (review.checksSummary.state === review.status ||
      (review.checksSummary.state === 'none' && review.status === 'neutral'))
  ) {
    return getChecksLabel(review, t)
  }
  const tone = outcome(review)
  return getRowSummary(tone === 'failure' ? 'failing' : tone, review, [])
}

export function WorkspaceCheckSummary({ rows }: { rows: WorkspaceCheckRow[] }) {
  const t = useTranslate()
  const counts = { passing: 0, failing: 0, pending: 0, cancelled: 0, neutral: 0, needsAction: 0 }
  for (const { read } of rows) {
    const review = read?.data?.review
    if (!review || read?.failed || review.state === 'closed' || review.state === 'merged') {
      continue
    }
    const tone = outcome(review)
    counts[tone === 'failure' ? 'failing' : tone === 'success' ? 'passing' : tone]++
  }
  const chips = getCheckCountChips(counts, t)
  if (!chips.length) {
    return null
  }
  return (
    <div className="flex shrink-0 flex-wrap gap-x-3 gap-y-1 border-b border-border/60 px-3 py-1.5 text-2xs text-muted-foreground">
      {chips.map(({ tone, label }) => {
        const Icon = CHECK_ICON[tone]
        return (
          <span key={tone} className="inline-flex items-center gap-1">
            <Icon className={cn('size-3', CHECK_COLOR[tone])} />
            {label}
          </span>
        )
      })}
    </div>
  )
}

function MemberStatus({ row }: { row: WorkspaceCheckRow }) {
  const t = useTranslate()
  const { read, branch, unavailable } = row
  const review = read?.data?.review
  if (unavailable || read?.failed) {
    return (
      <span className="inline-flex items-center gap-1.5 text-status-warning-text">
        <AlertCircle className="size-3.5" />
        {getRowSummary(unavailable ? 'unsupported' : 'refreshError', null, [])}
      </span>
    )
  }
  if (!branch) {
    return t('gitGraph.detachedHead', 'detached HEAD')
  }
  if (!read?.data) {
    return getRowSummary('loading', null, [])
  }
  if (!review) {
    return t('checks.noMemberReview', 'No PR or MR found for this branch')
  }
  const tone = outcome(review)
  const Icon = CHECK_ICON[tone]
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon className={cn('size-3.5 shrink-0', CHECK_COLOR[tone])} />
      <span className="truncate">{checkLabel(review, t)}</span>
      {review.mergeable === 'CONFLICTING' && (
        <span className="truncate text-destructive">· {getRowSummary('conflict', review, [])}</span>
      )}
    </span>
  )
}

export function WorkspaceCheckItem({
  row,
  onSelect
}: {
  row: WorkspaceCheckRow
  onSelect: () => void
}) {
  const t = useTranslate()
  const review = row.read?.data?.review
  return (
    <Button
      variant="ghost-inset"
      size="menu"
      type="button"
      onClick={onSelect}
      className="h-auto w-full min-w-0 justify-start text-left"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1 font-normal">
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex-1 truncate text-xs font-semibold">{row.member.displayName}</span>
          {review && (
            <span className="shrink-0 text-2xs text-muted-foreground">
              {reviewLabel(review, t)}
            </span>
          )}
        </span>
        {row.branch && (
          <span className="flex min-w-0 items-center gap-1.5 font-mono text-2xs text-muted-foreground">
            <GitBranch className="size-3 shrink-0" />
            <span className="truncate">{row.branch}</span>
          </span>
        )}
        {review && <span className="truncate text-xs">{review.title}</span>}
        <span className="flex min-w-0 text-2xs text-muted-foreground">
          <MemberStatus row={row} />
        </span>
      </span>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
    </Button>
  )
}

export function WorkspaceCheckDetails({ row }: { row: WorkspaceCheckRow }) {
  const t = useTranslate()
  const { read } = row
  const review = read?.data?.review
  const detail = read?.data?.taskFolderChecks
  const Icon = review?.provider === 'gitlab' ? GitMerge : GitPullRequest
  return (
    <div className="min-w-0">
      <div className="flex flex-col gap-2 border-b border-border px-3 py-3 text-xs">
        {row.branch && (
          <div className="break-all font-mono text-2xs text-muted-foreground">
            {row.branch}
            {review?.baseRefName && ` → ${review.baseRefName}`}
          </div>
        )}
        {review && (
          <a
            href={review.url}
            onClick={openAppHttpLinkFromAnchor}
            className="flex min-w-0 items-start gap-1.5 rounded-sm hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon className="mt-0.5 size-3.5 shrink-0" />
            <span className="min-w-0 flex-1 break-words">
              {reviewLabel(review, t)} · {review.title}
            </span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
        )}
        <div className="text-muted-foreground">
          <MemberStatus row={row} />
        </div>
      </div>
      {read?.pending && !detail ? (
        <div className="flex justify-center py-6">
          <LoadingSpinner className="size-4" />
        </div>
      ) : review && !read?.failed && detail === null ? (
        <p role="alert" className="px-3 py-2 text-xs text-status-warning-text">
          {t('auto.components.PullRequestPage.e04c027d98', 'Failed to load check details.')}
        </p>
      ) : review && detail ? (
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
          checksLoading={!!read?.pending}
          checkDetailsContextKey={row.key}
          worktreeId={row.id}
        />
      ) : null}
    </div>
  )
}
