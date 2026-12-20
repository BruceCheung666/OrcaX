import type { OrcaRuntimeService } from '../../../runtime/orca-runtime'
import { runCodexWorkspaceSetup } from '../../../runtime/workspaces/startup/codex-workspace-setup'
import type { Worktree } from '../../../../shared/worktree/types'
import type { WorktreeSetupLaunch } from '../../../../shared/worktree/creation/launch-types'

export async function runDesktopCodexSetup(
  runtime: Pick<
    OrcaRuntimeService,
    'provisionManagedWorktreeTerminals' | 'waitForSetupTerminalCompletion'
  >,
  worktree: Worktree,
  setup: WorktreeSetupLaunch,
  userAct: { wslUserAct?: true }
): Promise<boolean> {
  const result = await runCodexWorkspaceSetup(worktree, setup, {
    provision: (args) =>
      runtime.provisionManagedWorktreeTerminals({ ...args, ...userAct }, worktree),
    waitForSetup: (handle, signal) => runtime.waitForSetupTerminalCompletion(handle, signal)
  })
  return result.succeeded
}
