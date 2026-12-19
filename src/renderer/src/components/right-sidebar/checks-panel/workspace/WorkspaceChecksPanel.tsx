import type { ReactNode } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { TaskFolderRepoFilterBar } from '../../source-control/panel/TaskFolderRepoFilterBar'
import { TaskFolderStatusError } from '../../source-control/panel/TaskFolderStatusError'
import {
  reviewReference,
  WorkspaceCheckDetails,
  WorkspaceCheckItem,
  WorkspaceCheckSummary
} from './WorkspaceCheckRows'
import { useWorkspaceChecks, type ChecksWorkspace } from './use-workspace-checks'

export function WorkspaceChecksPanel({
  workspace,
  route,
  visible,
  anchor
}: {
  workspace: ChecksWorkspace
  route: TaskFolderSourceControlRoute
  visible: boolean
  anchor: ReactNode
}) {
  const t = useTranslate()
  const memberId = useAppStoreKey('rightSidebarChecksMemberId')
  const { rows, selected, showAnchor, loading, refreshing, failure, refresh } = useWorkspaceChecks(
    workspace,
    route,
    visible,
    memberId
  )
  function selectRepository(id: string) {
    appStoreActions.setRightSidebarTab('checks', { checksMemberId: id === 'all' ? undefined : id })
  }
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <TaskFolderRepoFilterBar
        repositories={rows.map(({ id, member, read }) => ({
          id,
          displayName: member.displayName,
          detail: read?.data?.review ? reviewReference(read.data.review) : undefined
        }))}
        total={rows.length}
        selectedRepoId={selected?.id ?? 'all'}
        onSelectRepo={selectRepository}
        refreshing={refreshing}
        onRefresh={showAnchor ? undefined : refresh}
        refreshLabel={t('auto.components.PullRequestPage.5d0f42766d', 'Refresh checks')}
      />
      {!selected && !failure && <WorkspaceCheckSummary rows={rows} />}
      {showAnchor ? (
        anchor
      ) : (
        <div
          key={selected?.id ?? 'all'}
          className="scrollbar-sleek min-h-0 flex-1 overflow-auto"
          aria-busy={refreshing}
        >
          {failure ? (
            <TaskFolderStatusError
              route={route}
              failure={failure}
              failedMessage={t(
                'checks.memberStatusFailed',
                'Could not read repository branches. Refresh checks to retry.'
              )}
            />
          ) : loading ? (
            <p role="status" className="px-3 py-4 text-xs text-muted-foreground">
              {t('sourceControl.multiRepo.loadingOverview', 'Checking repositories…')}
            </p>
          ) : selected ? (
            <WorkspaceCheckDetails key={selected.key} row={selected} />
          ) : (
            <div className="divide-y divide-border px-1">
              {rows.map((row) => (
                <div className="py-1" key={row.id}>
                  <WorkspaceCheckItem row={row} onSelect={() => selectRepository(row.id)} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
