import type { AgentCliPolicy } from '../../../shared/updater/agent-cli-update-mode'
import type { OrcaCloudCapabilities } from '../../../shared/orca-profiles/orca-cloud-capabilities'
import type { OrcaCloudTeamFeatureFlag } from '../../../shared/orca-profiles/orca-cloud-team-policy'

// Existing policy readers use their local defaults for every profile.
export function getActiveTeamCapabilities(): OrcaCloudCapabilities | undefined {
  return undefined
}

export function getActivePolicyRefreshState(): 'governed' | 'member' | 'personal' | undefined {
  return undefined
}

export function getActiveTeamProfileScope():
  | { profileId: string; userId: string; cloudProfileId: string; root: string }
  | undefined {
  return undefined
}

export function getActiveAgentCliPolicy(): AgentCliPolicy {
  return 'member'
}

const localPolicy = { cloudIdentity: '', policyGeneration: 0 }

export function captureAgentCliPolicy() {
  return localPolicy
}

export function onTeamCapabilitiesInvalidated(_listener: () => void): () => void {
  return () => {}
}

export function isTeamFeatureBlocked(_flag: OrcaCloudTeamFeatureFlag): boolean {
  return false
}

export function onTeamFeatureBlockChanged(
  _flag: OrcaCloudTeamFeatureFlag,
  _listener: (blocked: boolean) => void
): () => void {
  return () => {}
}
