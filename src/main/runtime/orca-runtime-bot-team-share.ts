import type { BotShareDevices } from '../bots/team-share/bot-share-access'
import { OrcaRuntimeWithLinearCommands } from './integrations/linear/linear-commands'

export abstract class OrcaRuntimeWithBotTeamShare extends OrcaRuntimeWithLinearCommands {
  /** The RPC server's teammate devices of shared bots, set as it is made; null without one. */
  botShareDevices: Pick<BotShareDevices, 'isOwnerDevice' | 'teammateOfDevice'> | null = null

  /** Ends each teammate's own workspace whose share of the agent is gone (`teammate-workspace-frame`). */
  abstract endUnsharedTeammateWorkspaces(opts?: { inventory?: boolean }): Promise<void>
}
