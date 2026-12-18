import { ArrowLeft, Check, ChevronDown, RefreshCw } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

type TaskFolderRepoFilterBarProps = {
  repositories: readonly { id: string; displayName: string; detail?: string | number }[]
  total: number
  selectedRepoId: string
  onSelectRepo: (id: string) => void
  disabled?: boolean
  refreshing?: boolean
  onRefresh?: () => void
  refreshLabel?: string
  rightSlot?: React.ReactNode
}

export function TaskFolderRepoFilterBar({
  repositories,
  total,
  selectedRepoId,
  onSelectRepo,
  refreshing,
  disabled,
  onRefresh,
  refreshLabel,
  rightSlot
}: TaskFolderRepoFilterBarProps): React.JSX.Element {
  const t = useTranslate()
  const allReposLabel = t('sourceControl.multiRepo.allRepos', 'All repos')
  const all = { id: 'all', displayName: allReposLabel, detail: total }
  const selected = repositories.find((repo) => repo.id === selectedRepoId) ?? all
  const refreshTitle = refreshLabel ?? t('sourceControl.multiRepo.refresh', 'Refresh repositories')

  return (
    <div className="flex shrink-0 items-center gap-1.5 border-b border-border/60 px-3 py-1.5">
      {selected.id !== 'all' && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          onClick={() => onSelectRepo('all')}
          aria-label={allReposLabel}
          title={allReposLabel}
        >
          <ArrowLeft className="size-3.5" />
        </Button>
      )}
      <div className="flex min-w-0 flex-1 items-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              className="min-w-0 max-w-full shrink"
              disabled={disabled}
              title={selected.displayName}
            >
              <span className="min-w-0 truncate">{selected.displayName}</span>
              <ChevronDown className="size-3 shrink-0 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56 max-w-[calc(100vw-1rem)]">
            {[all, ...repositories].map((repo) => {
              const active = selected.id === repo.id
              return (
                <DropdownMenuItem
                  key={repo.id}
                  aria-current={active || undefined}
                  title={repo.displayName}
                  onSelect={() => onSelectRepo(repo.id)}
                >
                  <Check
                    className={cn('size-3.5 shrink-0', active ? 'opacity-100' : 'opacity-0')}
                  />
                  <span className="min-w-0 flex-1 truncate">{repo.displayName}</span>
                  {repo.detail != null && (
                    <span className="shrink-0 font-mono text-2xs tabular-nums text-muted-foreground">
                      {repo.detail}
                    </span>
                  )}
                </DropdownMenuItem>
              )
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {rightSlot}
        {onRefresh && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={refreshing}
                onClick={onRefresh}
                aria-label={refreshTitle}
              >
                <RefreshCw className={cn('size-3', refreshing && 'motion-safe:animate-spin')} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{refreshTitle}</TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  )
}
