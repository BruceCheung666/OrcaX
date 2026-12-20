import type { PtyIncarnationId } from '../../../../shared/terminal/pty/lifecycle/pty-incarnation'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { SleepingAgentLaunchConfig } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { DaemonLaunchNote } from '../../../daemon/protocol/daemon-launch-note-protocol'

export type PtyRegistrationBinding = {
  tabId: string
  leafId: string
  incarnationId?: PtyIncarnationId
  /** Handle allocated for the replacement incarnation, when one is known. */
  terminalHandle?: string
  agentLaunchAuthority?: {
    launchToken: string
    launchAgent: TuiAgent
    launchConfig?: SleepingAgentLaunchConfig
  }
  /** The agent a fresh spawn's launch command starts, whose submits wait for its composer. */
  launchedAgent?: TuiAgent
  codexProviderId?: string
  providerReattachLaunchIdentity?: {
    incarnationId: PtyIncarnationId
    launchAgent: TuiAgent
    codexProviderId?: string
  }
  /** A newly started process, which runs no launch but an admitted one. */
  freshSpawn?: true
  /** A reattach, with its host's launch note; none when the host keeps no notes (an older daemon, SSH). */
  reattach?: { launchNote?: DaemonLaunchNote | null }
}
