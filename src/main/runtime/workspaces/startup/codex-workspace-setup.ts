import { SETUP_AGENT_WAIT_TIMEOUT_SECONDS } from '../../../../shared/agent-launch/startup/setup-agent-sequencing'
import type { CreateWorktreeResult } from '../../../../shared/worktree/create-types'
import type { Worktree } from '../../../../shared/worktree/types'
import type { RuntimeLocalWorktreeTerminalPorts } from './runtime-local-worktree-terminal-startup'
import { setupPlatform } from './worktree-initial-terminals'
import { ownerSurfacing } from '../../terminal/launch/terminal-presentation'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'

type Setup = NonNullable<CreateWorktreeResult['setup']>
type SetupPorts = Pick<RuntimeLocalWorktreeTerminalPorts, 'provision' | 'waitForSetup'>

export const CODEX_SETUP_FAILED =
  'Setup did not finish successfully. Third-party Codex was not started.'

export function needsCodexSetup(agent: string | undefined, setup?: Setup): boolean {
  return agent === THIRD_PARTY_CODEX && setup?.waitForAgentStartup === true
}

// The provider process must exec directly. Only the separate setup terminal may run a shell wrapper.
export async function runCodexWorkspaceSetup(
  worktree: Pick<Worktree, 'id' | 'path'>,
  setup: Setup,
  ports: SetupPorts,
  activate = false
): Promise<{ setupSpawned: boolean; setupTerminalHandle: string | null; succeeded: boolean }> {
  let setupSpawned = false
  let setupTerminalHandle: string | null = null
  try {
    const provisioned = await ports.provision({
      worktreeSelector: `id:${worktree.id}`,
      worktreeId: worktree.id,
      worktreePath: worktree.path,
      setup,
      hasStartupTerminal: false,
      callerProvidesSurface: true,
      setupOnly: true,
      setupCommandPlatform: setupPlatform(
        setup,
        process.platform === 'win32' ? 'windows' : 'posix'
      ),
      observeSetupCompletion: true,
      ...ownerSurfacing(activate)
    })
    setupSpawned = provisioned.setupSpawned
    setupTerminalHandle = provisioned.setupTerminalHandle
    if (setupSpawned && setupTerminalHandle && ports.waitForSetup) {
      const result = await ports.waitForSetup(
        setupTerminalHandle,
        AbortSignal.timeout(SETUP_AGENT_WAIT_TIMEOUT_SECONDS * 1000)
      )
      return { setupSpawned, setupTerminalHandle, succeeded: result.exitCode === 0 }
    }
  } catch {
    // A lost PTY leaves the outcome unknown.
  }
  return { setupSpawned, setupTerminalHandle, succeeded: false }
}
