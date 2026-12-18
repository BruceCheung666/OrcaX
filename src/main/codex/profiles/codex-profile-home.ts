import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { AgentSessionPreSpawnError } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { getProfileUserDataPath } from '../../orca-profiles/profile-storage-paths'
import {
  isCodexProfileId,
  isLinkedCodexProfileId,
  parseCodexProfile,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import { linkedCodexIdForHome, reservedCodexHome } from './codex-linked-path'
import type { AgentSessionAccountHome } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'

export const CODEX_PROFILE_DIRECTORY = 'codex-profiles'

export function codexProfileHome(id: string, userData = getProfileUserDataPath()): string {
  if (!isCodexProfileId(id)) {
    throw new Error('Invalid Codex profile ID.')
  }
  return isLinkedCodexProfileId(id)
    ? reservedCodexHome(id, userData)
    : join(userData, CODEX_PROFILE_DIRECTORY, id)
}

export function codexProfileIdForHome(path: string): string | undefined {
  const id = basename(path)
  return basename(dirname(path)) === CODEX_PROFILE_DIRECTORY &&
    isCodexProfileId(id) &&
    !isLinkedCodexProfileId(id)
    ? id
    : linkedCodexIdForHome(path)
}

export function isCodexProfileHome(path: string): boolean {
  return codexProfileIdForHome(path) !== undefined
}

export function codexProfileTrustFiles(home?: string | null): string[] | undefined {
  if (!home) {
    return undefined
  }
  const id = codexProfileIdForHome(home)
  if (!id) {
    return undefined
  }
  return isLinkedCodexProfileId(id) ? [] : [join(home, 'config.toml')]
}

// Only a path captured by this host can bind a CLI adoption to a named profile.
export function codexProfileTranscriptId(path: string): string | undefined {
  if (!isAbsolute(path)) {
    return undefined
  }
  const parts = normalize(path).split(sep)
  for (let i = parts.length - 2; i > 0; i--) {
    if (parts[i] !== 'sessions' && parts[i] !== 'archived_sessions') {
      continue
    }
    const home = parts.slice(0, i).join(sep)
    const id = codexProfileIdForHome(home)
    if (id && home === codexProfileHome(id)) {
      return id
    }
  }
  return undefined
}

export function requireCodexProfile(
  settings: { codexProfiles?: readonly CodexProfile[] } | undefined,
  id: string
): CodexProfile {
  const matches = settings?.codexProfiles?.filter((profile) => profile.id === id)
  const parsed = parseCodexProfile(matches?.length === 1 ? matches[0] : null)
  if ('problem' in parsed) {
    throw new AgentSessionPreSpawnError(
      'Codex profile unavailable. Check Settings → Agents on the execution host.',
      { reason: 'codexProfileUnavailable' }
    )
  }
  return parsed.profile
}

export function boundCodexProfileId(home: AgentSessionAccountHome): string | undefined {
  if ('kind' in home || home.variable !== 'CODEX_HOME') {
    return undefined
  }
  const id = home.codexProfileId ?? codexProfileIdForHome(home.path)
  if (id !== undefined && normalize(home.path) !== codexProfileHome(id)) {
    throw new Error('The Codex profile does not match this conversation’s home.')
  }
  return id
}

export function assertCodexProfileCurrent(
  profile: CodexProfile,
  profiles: readonly CodexProfile[] | undefined
): void {
  const current = requireCodexProfile({ codexProfiles: profiles }, profile.id)
  if (
    current.baseUrl !== profile.baseUrl ||
    current.model !== profile.model ||
    current.apiKeyEnv !== profile.apiKeyEnv ||
    current.linked?.binding !== profile.linked?.binding ||
    JSON.stringify(current.models) !== JSON.stringify(profile.models)
  ) {
    throw new AgentSessionPreSpawnError('Codex profile changed during launch. Try again.', {
      reason: 'codexProfileUnavailable'
    })
  }
}
