import { dirname, join } from 'node:path'
import {
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../../shared/agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { mapWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import type { SkillDiscoveryResult } from '../../../shared/skills/discovery/skills'
import { codexProviderHome, providerEntry } from '../../codex/providers/codex-provider-paths'
import { stablePathId } from '../discovery/skill-discovery-classification'
import type { SkillScanRoot } from '../discovery/skill-discovery-sources'
import { discoverSkills } from '../discovery/skill-native-discovery'

async function providerSkillRoot(
  settings: CodexProvidersSettings,
  id: string
): Promise<SkillScanRoot | null> {
  const provider = resolveCodexProvider(settings, id)
  if (!provider) {
    return null
  }
  const home = codexProviderHome(provider.id)
  const parent = dirname(home)
  const path = join(home, 'skills')
  // Listing skills must never create a home or follow a redirected provider directory.
  for (const dir of [dirname(dirname(parent)), dirname(parent), parent, home, path]) {
    const entry = await providerEntry(dir).catch(() => null)
    if (!entry?.isDirectory()) {
      return null
    }
  }
  return {
    id: `codex-provider-${stablePathId(path)}`,
    label: provider.name,
    path,
    sourceKind: 'home',
    providers: ['codex'],
    owner: THIRD_PARTY_CODEX,
    readers: 'owner'
  }
}

export async function codexProviderSkills(
  settings: CodexProvidersSettings,
  scope: 'all' | { id: string }
): Promise<SkillDiscoveryResult> {
  const ids = scope === 'all' ? (settings.codexProviders ?? []).map((p) => p.id) : [scope.id]
  const roots = await mapWithConcurrency(ids, 4, (id) => providerSkillRoot(settings, id))
  const onlyRoots = roots.filter((root) => root !== null)
  return onlyRoots.length
    ? discoverSkills({ onlyRoots, refresh: scope === 'all' })
    : { skills: [], sources: [], scannedAt: Date.now() }
}
