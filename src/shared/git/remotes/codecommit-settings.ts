import { isCodeCommitRegion, type CodeCommitRemote } from './codecommit-endpoint'

export type CodeCommitSettings = {
  profile?: string
  region?: string
}

export function applyCodeCommitSettings(
  remote: CodeCommitRemote,
  settings?: CodeCommitSettings
): CodeCommitRemote {
  return {
    ...remote,
    ...(settings?.profile && { profile: settings.profile }),
    ...(settings?.region && { region: settings.region })
  }
}

export function isCodeCommitProfile(value: string): boolean {
  return /^[\w][\w.+/@:=-]{0,127}$/.test(value)
}

// Only an explicit null patch clears the binding. A malformed field must not switch accounts.
export function normalizeCodeCommitSettings(value: unknown): CodeCommitSettings | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const profile = 'profile' in value ? value.profile : undefined
  const region = 'region' in value ? value.region : undefined
  if (
    (profile !== undefined && typeof profile !== 'string') ||
    (region !== undefined && typeof region !== 'string')
  ) {
    return undefined
  }
  const name = profile?.trim()
  const location = region?.trim().toLowerCase()
  if (
    (!name && !location) ||
    (name && !isCodeCommitProfile(name)) ||
    (location && !isCodeCommitRegion(location))
  ) {
    return undefined
  }
  return { ...(name && { profile: name }), ...(location && { region: location }) }
}
