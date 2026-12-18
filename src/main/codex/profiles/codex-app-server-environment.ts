import {
  selectedCodexModel,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import { verifyLinkedCodexProfile } from './codex-linked-config'
import { assertCodexProfileCurrent, requireCodexProfile } from './codex-profile-home'
import {
  codexProfileEnvironment,
  codexProfileEnvDeletions,
  codexProfileKeyAlias,
  codexProfileSecret
} from './codex-profile-launch'

export function liveCodexProfileCheck(
  profile: CodexProfile,
  resolveProfiles: (() => readonly CodexProfile[]) | undefined
): (model?: string) => Promise<void> {
  const id = profile.id
  const alias = codexProfileKeyAlias(profile)
  return async (model) => {
    const current = requireCodexProfile({ codexProfiles: resolveProfiles?.() }, id)
    if (codexProfileKeyAlias(current) !== alias) {
      throw new Error('The Codex profile changed. Restart this session.')
    }
    selectedCodexModel(current, model)
    if (current.linked) {
      await verifyLinkedCodexProfile(current)
    }
    assertCodexProfileCurrent(current, resolveProfiles?.())
  }
}

export async function codexAppServerEnvironment(
  input: Record<string, string>,
  resolveProfiles: (() => readonly CodexProfile[]) | undefined,
  home: string,
  profile?: CodexProfile,
  purpose: 'chat' | 'metadata' = 'chat'
): Promise<{ env: Record<string, string>; envToDelete: string[] }> {
  const secret = profile && purpose === 'chat' ? await codexProfileSecret(profile) : null
  const profiles = resolveProfiles?.() ?? []
  if (profile) {
    assertCodexProfileCurrent(profile, profiles)
    const isolated = codexProfileEnvironment(input, profiles, profile, home, secret)
    isolated.envToDelete.push('ORCA_CODEX_HOME')
    return isolated
  }
  const env = { ...input }
  const envToDelete = codexProfileEnvDeletions(env, profiles)
  for (const key of envToDelete) {
    delete env[key]
  }
  return { env, envToDelete }
}
