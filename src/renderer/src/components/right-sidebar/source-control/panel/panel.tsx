import { memo } from 'react'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { WorkspaceResources } from './WorkspaceResources'
import { IndexHunksProvider } from './IndexHunks'
import { taskFolderSourceControlTarget } from '@/runtime/source-control/git/runtime-task-folder-client'
import { useOriginalFolderProject } from '../../folder-workspaces/use-original-folder-project'
import { OriginalFolderOverview } from '../../folder-workspaces/OriginalFolderOverview'
import { SourceControlPanelReady } from './panel-ready'
import { TaskFolderRepositoryPanel } from './task-folder-repo-source-control'
import { useSourceControlPanelModel } from './use-panel-model'
import { useSourceControlScope } from './worktree-scope'

function SourceControlSingleRepoPanel(): React.JSX.Element {
  const t = useTranslate()
  const model = useSourceControlPanelModel()
  const { activeRepo, activeWorktree, isFolder, worktreePath } = model

  if (!activeWorktree || !activeRepo || !worktreePath) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">
        {t(
          'auto.components.right.sidebar.SourceControl.c07b236287',
          'Select a workspace to view changes'
        )}
      </div>
    )
  }
  if (isFolder) {
    return (
      <div className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">
        {t(
          'auto.components.right.sidebar.SourceControl.e131cd7128',
          'Source Control is only available for Git repositories'
        )}
      </div>
    )
  }
  return (
    <IndexHunksProvider
      key={JSON.stringify([activeWorktree.hostId, activeWorktree.id, activeWorktree.instanceId])}
      worktreeId={activeWorktree.id}
      refresh={model.refreshActiveGitStatusAfterMutation}
      target={model.activeConnectionId ? null : model.activeRepoTarget}
    >
      <SourceControlPanelReady
        activeRepo={activeRepo}
        activeWorktree={activeWorktree}
        currentWorktreeId={activeWorktree.id}
        model={model}
        worktreePath={worktreePath}
      />
    </IndexHunksProvider>
  )
}

function SourceControlActiveWorkspacePanel(): React.JSX.Element {
  const activeWorktree = useActiveWorktree()
  const activeRepo = useRepoById(activeWorktree?.repoId ?? null)
  const originalProject = useOriginalFolderProject(activeRepo, activeWorktree)
  if (activeRepo && activeWorktree && !activeWorktree.workspaceId && originalProject) {
    return (
      <OriginalFolderOverview key={activeWorktree.id} repo={activeRepo} project={originalProject} />
    )
  }

  const panel = <SourceControlSingleRepoPanel />
  if (!activeRepo || !activeWorktree?.path) {
    return panel
  }
  const body = (
    <TaskFolderRepositoryPanel
      activeRepo={activeRepo}
      activeWorktree={activeWorktree}
      view="source-control"
    >
      {panel}
    </TaskFolderRepositoryPanel>
  )
  if (!activeWorktree.workspaceId) {
    return body
  }
  const hostId = activeWorktree.hostId ?? getRepoExecutionHostId(activeRepo)
  const target = taskFolderSourceControlTarget(hostId)
  return (
    <div className="flex h-full min-h-0 flex-col">
      {target && (
        <WorkspaceResources
          key={JSON.stringify([hostId, activeWorktree.id])}
          repo={activeRepo}
          worktree={activeWorktree}
          route={{ target, worktreeId: activeWorktree.id, hostId }}
        />
      )}
      <div className="min-h-0 flex-1">{body}</div>
    </div>
  )
}

export const SourceControlPanel = memo(function SourceControlPanel() {
  useUiLanguageRevision()
  const scoped = useSourceControlScope() !== null
  if (scoped) {
    return <SourceControlSingleRepoPanel />
  }
  return <SourceControlActiveWorkspacePanel />
})
