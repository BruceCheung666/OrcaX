import { useOriginalFolderProject } from '../../folder-workspaces/use-original-folder-project'
import { OriginalFolderOverview } from '../../folder-workspaces/OriginalFolderOverview'
import { memo } from 'react'
import { hasWorkspaceGitMembers } from '../../../../../../shared/workspace/workspace'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { GitSourceControlPanel } from './panel-ready'
import { WorkspaceResources } from './WorkspaceResources'
import { TaskFolderUnifiedSourceControl } from './TaskFolderUnifiedSourceControl'
import { useSourceControlSelection } from '../listing/use-worktree-context'
import { useTaskFolderSourceControlRoute } from './use-task-folder-source-control-route'

export const SourceControlPanel = memo(function SourceControlPanel() {
  const t = useTranslate()
  useUiLanguageRevision()
  const { activeWorktree, activeRepo } = useSourceControlSelection()
  const originalProject = useOriginalFolderProject(activeRepo, activeWorktree)
  const isFolder = Boolean(activeWorktree?.workspaceId) || (activeRepo && isFolderRepo(activeRepo))
  const multiRepo =
    hasWorkspaceGitMembers(activeWorktree) &&
    (isFolder || (activeWorktree?.taskFolderMembers?.length ?? 0) > 1)
  const taskFolderRoute = useTaskFolderSourceControlRoute(
    activeWorktree && (activeWorktree.workspaceId || multiRepo)
      ? { worktreeId: activeWorktree.id, hostId: activeWorktree.hostId }
      : null
  )
  if (!activeWorktree || !activeRepo || !activeWorktree.path) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-muted-foreground px-4 text-center">
        {t(
          'auto.components.right.sidebar.SourceControl.c07b236287',
          'Select a workspace to view changes'
        )}
      </div>
    )
  }
  if (originalProject) {
    return (
      <OriginalFolderOverview key={activeWorktree.id} repo={activeRepo} project={originalProject} />
    )
  }
  if (taskFolderRoute && activeWorktree.taskFolderRoot) {
    return (
      <div className="flex min-h-0 h-full flex-col overflow-auto scrollbar-sleek">
        {activeWorktree.workspaceId && (
          <WorkspaceResources
            key={activeWorktree.workspaceId}
            worktree={activeWorktree}
            repo={activeRepo}
            route={taskFolderRoute}
          />
        )}
        {multiRepo && (
          <TaskFolderUnifiedSourceControl
            key={JSON.stringify([
              activeWorktree.hostId,
              activeWorktree.id,
              activeWorktree.taskFolderId
            ])}
            workspace={activeWorktree}
            taskFolderId={activeWorktree.taskFolderId}
            route={taskFolderRoute}
            taskFolderRoot={activeWorktree.taskFolderRoot}
            members={activeWorktree.taskFolderMembers ?? []}
            anchorCheckoutPath={isFolder ? '' : activeWorktree.path}
            anchorContent={isFolder ? null : <GitSourceControlPanel />}
          />
        )}
      </div>
    )
  }
  if (isFolder) {
    return (
      <div className="flex items-center justify-center h-full text-xs text-muted-foreground px-4 text-center">
        {t(
          'auto.components.right.sidebar.SourceControl.e131cd7128',
          'Source Control is only available for Git repositories'
        )}
      </div>
    )
  }
  return <GitSourceControlPanel />
})
