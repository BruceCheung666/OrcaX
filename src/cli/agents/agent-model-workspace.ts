import type { HandlerContext } from '../dispatch/dispatch'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  parseRoutableExecutionHostId,
  toSshExecutionHostId
} from '../../shared/execution-host/execution-host'
import { readOrchestrationCompatibilityEvidence } from '../../shared/orchestration/orchestration-compatibility-evidence'
import { isFloatingWorkspaceId } from '../../shared/workspace/identity/floating-workspace-worktree'
import type { RuntimeWorktreeRecord } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import { getWslCallerDistro } from '../hosts/wsl-caller-distro'
import { isLaunchedByAnotherRuntime } from '../runtime/connection/runtime-source-fence'
import { getCallerWorkspaceIds } from '../workspace-selection/caller-host-worktree-selection'
import {
  getRequiredWorktreeSelector,
  resolveCurrentWorktreeSelector
} from '../workspace-selection/workspace-selector'

export async function modelWorkspace({ flags, client, cwd }: HandlerContext) {
  let selector: string | undefined
  let callerHost: string | undefined
  if (flags.has('worktree')) {
    selector = await getRequiredWorktreeSelector(flags, 'worktree', cwd, client)
  } else if (!client.isRemote && !isLaunchedByAnotherRuntime(process.env, client.userDataPath)) {
    const host = readOrchestrationCompatibilityEvidence(process.env)?.host
    if (getWslCallerDistro(cwd) || host?.kind === 'wsl') {
      throw new RuntimeClientError(
        'capability_unsupported',
        'To list models in WSL, query an OrcaX runtime running inside that distro.'
      )
    }
    if (process.env.ORCA_CLI_CWD && !host) {
      throw new RuntimeClientError(
        'worktree_execution_host_unresolved',
        'This forwarded shell did not identify its execution host. Pass --worktree with an exact workspace selector.'
      )
    }
    const id = getCallerWorkspaceIds().find((candidate) => !isFloatingWorkspaceId(candidate))
    if (host?.kind === 'ssh') {
      callerHost = toSshExecutionHostId(host.targetId)
      selector = id ? `id:${id}` : await resolveCurrentWorktreeSelector(cwd, client)
    } else if (id) {
      selector = `id:${id}`
    }
  }
  if (!selector) {
    return undefined
  }
  const response = await client.call<{ worktree: RuntimeWorktreeRecord }>('worktree.show', {
    worktree: selector,
    matchFolderWorkspaces: true
  })
  const { worktree } = response.result
  if (
    !parseRoutableExecutionHostId(worktree.hostId) ||
    (callerHost && worktree.hostId !== callerHost)
  ) {
    throw new RuntimeClientError(
      'worktree_execution_host_unresolved',
      'OrcaX could not verify the execution host for this workspace. Check its address with orcax worktree show.'
    )
  }
  return response
}
