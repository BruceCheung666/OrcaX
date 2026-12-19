import type { ManagedWorkspacePlan } from '../../../runtime/workspaces/task-folder/workspace-plan'
import { registerWorkspace } from '../../../runtime/workspaces/creation/register-workspace'
import type { Repo } from '../../../../shared/repository/repo-types'
import type { CreateWorktreeResult } from '../../../../shared/worktree/create-types'
import type { Store } from '../../../persistence/loading-store/store'
import type { CreateWorktreeArgsWithSystemProvenance } from '../ipc-context-schemas'
import { mergeFolderWorkspace } from '../folder-workspace-model'
import {
  isPreparedFolderSetup,
  prepareFolderWorktreeSetup
} from '../../../runtime/workspaces/creation/runtime-folder-worktree-setup'
import { getLocalProjectWorktreeGitOptions } from '../../../workspaces/execution-host/project-runtime-git-options'

export async function createFolderWorkspace(
  args: CreateWorktreeArgsWithSystemProvenance,
  repo: Repo,
  store: Store,
  plan?: ManagedWorkspacePlan
): Promise<CreateWorktreeResult> {
  const { worktreeId, meta, materializedTaskFolder } = await registerWorkspace({
    request: args,
    repo,
    store,
    plan,
    source: 'desktop'
  })
  const worktree = mergeFolderWorkspace(repo, worktreeId, meta)
  // The window opens the Setup tab from `setup`, as for a new worktree.
  const prepared = await prepareFolderWorktreeSetup({
    getRegisteredMemberRepo: (id) => store.getRepo(id),
    // A desktop create is the user's act, as for a new worktree.
    request: { ...args, wslUserAct: true },
    repo,
    worktree,
    settings: store.getSettings(),
    runtimeTarget: () => getLocalProjectWorktreeGitOptions(store, repo),
    shouldUseSetupRunner: true
  })
  const setup = isPreparedFolderSetup(prepared) ? prepared : undefined
  const warning = [prepared?.warning, materializedTaskFolder?.staleBaseWarning]
    .filter(Boolean)
    .join(' ')
  return {
    worktree,
    ...(setup?.setup ? { setup: setup.setup } : {}),
    ...(setup?.setupTrustMismatch ? { setupTrustMismatch: setup.setupTrustMismatch } : {}),
    ...(warning ? { warning } : {})
  }
}
