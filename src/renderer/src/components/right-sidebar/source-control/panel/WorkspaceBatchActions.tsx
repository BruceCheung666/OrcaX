import {
  ArrowUp,
  ChevronDown,
  GitCommitHorizontal,
  GitPullRequest,
  Loader2,
  RefreshCw
} from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { WorkspaceBatchAction } from './task-folder-review-session'

type Props = {
  running: WorkspaceBatchAction | null
  commitDisabled: boolean
  pushDisabled: boolean
  syncDisabled: boolean
  commitCount: number
  repoCount: number
  batch: boolean
  supportsSync: boolean
  onRun: (action: WorkspaceBatchAction) => void
}

export function WorkspaceBatchActions({
  running,
  commitDisabled,
  pushDisabled,
  syncDisabled,
  commitCount,
  repoCount,
  batch,
  supportsSync,
  onRun
}: Props) {
  const t = useTranslate()
  const publish = batch
    ? t('sourceControl.multiRepo.batchPushPr', 'Push & PR ({{count}})', { count: repoCount })
    : t('sourceControl.multiRepo.pushPr', 'Push & PR')
  const syncHint = t(
    'sourceControl.multiRepo.syncHint',
    'Sync clean repositories tracking a same-name remote branch. Only fast-forward pulls and regular pushes are allowed.'
  )
  const busy = <Loader2 className="size-3 motion-safe:animate-spin" />
  return (
    <div className="grid grid-cols-1 gap-1.5 @min-[260px]:grid-cols-2">
      <Button
        type="button"
        variant="composer-primary"
        size="xs-tight"
        className={supportsSync ? 'min-w-0 @min-[260px]:col-span-2' : 'min-w-0'}
        disabled={commitDisabled}
        onClick={() => onRun('commit')}
      >
        {running === 'commit' ? (
          busy
        ) : (
          <GitCommitHorizontal className="hidden size-3.5 @min-[260px]:block" />
        )}
        <span className="truncate">
          {batch
            ? t('sourceControl.multiRepo.batchCommit', 'Commit ({{count}})', { count: commitCount })
            : t('sourceControl.multiRepo.commit', 'Commit')}
        </span>
      </Button>
      {supportsSync && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="min-w-0">
              <Button
                type="button"
                variant="outline"
                size="xs-tight"
                className="w-full"
                disabled={syncDisabled}
                onClick={() => onRun('sync')}
                aria-description={syncHint}
              >
                {running === 'sync' ? (
                  busy
                ) : (
                  <RefreshCw className="hidden size-3 @min-[280px]:block" />
                )}
                <span className="truncate">
                  {t('sourceControl.multiRepo.batchSync', 'Sync ({{count}})', { count: repoCount })}
                </span>
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-60">{syncHint}</TooltipContent>
        </Tooltip>
      )}
      <ButtonGroup className="w-full min-w-0">
        <Button
          type="button"
          variant="outline"
          size="xs-tight"
          className="min-w-0 flex-1"
          disabled={pushDisabled}
          onClick={() => onRun('push')}
        >
          {running === 'push' || running === 'publish' ? (
            busy
          ) : (
            <ArrowUp className="hidden size-3 @min-[300px]:block" />
          )}
          <span className="truncate">
            {t('sourceControl.multiRepo.batchPush', 'Push ({{count}})', { count: repoCount })}
          </span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="xs-tight"
              disabled={pushDisabled}
              aria-label={publish}
            >
              <ChevronDown className="size-3" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem disabled={pushDisabled} onSelect={() => onRun('publish')}>
              <GitPullRequest className="size-3.5" />
              {publish}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </ButtonGroup>
    </div>
  )
}
