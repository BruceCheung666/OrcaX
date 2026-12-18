import type { AgentLaunchSettingsMutation } from '../../../../shared/agent-launch/choices/agent-launch-settings'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentCapabilityProof } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { CODEX_PROFILES_RUNTIME_CAPABILITY } from '../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import type {
  CodexProfileToolRequest,
  CodexProfileToolResult
} from '../../../../shared/agent-accounts/codex/codex-profile-tools'
import type { AgentLaunchSettingsOwner } from './agent-launch-settings-transport'

async function codexProfileHostProof(owner: AgentLaunchSettingsOwner) {
  const proof = await runtimeEnvironmentCapabilityProof(
    owner.environmentId,
    CODEX_PROFILES_RUNTIME_CAPABILITY,
    15_000
  )
  if (!proof.supported) {
    throw new Error('codex_profiles_unsupported')
  }
  return {
    expectedEnvironmentRuntimeId: owner.runtimeId ?? proof.runtimeId,
    expectedEnvironmentPairingRevision: owner.pairingRevision ?? proof.pairingRevision
  }
}

export async function runCodexProfileTool(
  owner: AgentLaunchSettingsOwner | null,
  request: CodexProfileToolRequest
): Promise<CodexProfileToolResult> {
  try {
    const timeoutMs = 15_000
    if (!owner) {
      return await callRuntimeRpc({ kind: 'local' }, 'settings.codexProfile', request, {
        timeoutMs
      })
    }
    return await callRuntimeRpc(
      { kind: 'environment', environmentId: owner.environmentId },
      'settings.codexProfile',
      request,
      { timeoutMs, ...(await codexProfileHostProof(owner)) }
    )
  } catch {
    return { problem: 'unavailable' }
  }
}

export async function agentSettingsMutationTarget(
  owner: AgentLaunchSettingsOwner,
  type: AgentLaunchSettingsMutation['type']
) {
  return type === 'save-codex-profile' || type === 'remove-codex-profile'
    ? codexProfileHostProof(owner)
    : { expectedEnvironmentPairingRevision: owner.pairingRevision }
}
