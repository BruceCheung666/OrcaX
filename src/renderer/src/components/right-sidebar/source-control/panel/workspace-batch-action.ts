import { toast } from 'sonner'
import type { MultiRepoRepositoryStatus } from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import { openSystemHttpLink } from '@/lib/browser/navigation/http-link-routing'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { Translate } from '@/i18n/use-translate'
import {
  commitTaskFolderMember,
  pushTaskFolderMember,
  syncTaskFolderMember,
  type TaskFolderSourceControlRoute
} from '@/runtime/source-control/git/runtime-task-folder-client'
import type { WorkspaceBatchAction } from './task-folder-review-session'

type Batch = {
  action: WorkspaceBatchAction
  route: TaskFolderSourceControlRoute
  jobs: { repo: MultiRepoRepositoryStatus; paths: string[] }[]
  message: string
  stagedOnly: boolean
}

export async function runWorkspaceBatch(
  { action, route, jobs, message, stagedOnly }: Batch,
  t: Translate
): Promise<boolean> {
  const succeeded: string[] = []
  const errors: string[] = []
  for (const { repo, paths } of jobs) {
    try {
      if (action === 'commit') {
        const result = await commitTaskFolderMember(route, {
          memberRootPath: repo.rootPath,
          message: message.trim(),
          stageAllIfIndexEmpty: !stagedOnly,
          expectedStatus: repo.statusToken,
          ...(!stagedOnly ? { selectedPaths: paths } : {})
        })
        succeeded.push(`${repo.displayName} (${result.commitHash})`)
      } else if (action === 'sync') {
        const result = await syncTaskFolderMember(route, repo.rootPath, repo.statusToken)
        const direction = result.action === 'pulled' ? ' ↓' : result.action === 'pushed' ? ' ↑' : ''
        succeeded.push(`${repo.displayName}${direction}`)
      } else {
        const result = await pushTaskFolderMember(route, repo.rootPath, repo.statusToken)
        succeeded.push(`${repo.displayName} → ${result.remote}/${result.branch}`)
        if (action === 'publish' && result.compareUrl) {
          await openSystemHttpLink(result.compareUrl)
        }
      }
    } catch (error) {
      errors.push(`${repo.displayName}: ${readIpcErrorDetail(error) ?? String(error)}`)
    }
  }
  if (succeeded.length) {
    const repos = succeeded.join(', ')
    toast.success(
      action === 'commit'
        ? t('sourceControl.multiRepo.batchCommitted', 'Committed {{summary}}', { summary: repos })
        : action === 'sync'
          ? t('sourceControl.multiRepo.batchSynced', 'Synced {{repos}}', { repos })
          : t('sourceControl.multiRepo.batchPushed', 'Pushed {{repos}}', { repos })
    )
  }
  if (errors.length) {
    toast.error(errors.join('\n'))
  }
  return succeeded.length > 0 && !errors.length
}
