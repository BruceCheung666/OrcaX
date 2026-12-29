import type { WorkspaceCreationsPart } from '../../../runtime/workspaces/creation/workspace-creations-part'
import { runCodexWorkspaceSetup } from '../../../runtime/workspaces/startup/codex-workspace-setup'
import type { Worktree } from '#shared/worktree/types'
import type { WorktreeSetupLaunch } from '#shared/worktree/creation/launch-types'

export async function runDesktopCodexSetup(
  workspaceCreation: Pick<
    WorkspaceCreationsPart,
    'provisionManagedWorktreeTerminals' | 'waitForSetupTerminalCompletion'
  >,
  worktree: Worktree,
  setup: WorktreeSetupLaunch,
  userAct: { wslUserAct?: true }
): Promise<boolean> {
  const result = await runCodexWorkspaceSetup(worktree, setup, {
    provision: (args) =>
      workspaceCreation.provisionManagedWorktreeTerminals({ ...args, ...userAct }, worktree),
    waitForSetup: (handle, signal) =>
      workspaceCreation.waitForSetupTerminalCompletion(handle, signal)
  })
  return result.succeeded
}
