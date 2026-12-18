import type { AgentModelCatalogSuccess } from '../../../native-chat/agent-model-catalog/agent-model-catalog-entry'
import type { AgentSessionAccountHome } from '../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { boundCodexProfileId, requireCodexProfile } from '../../profiles/codex-profile-home'
import {
  codexProfileModels,
  type CodexProfile
} from '../../../../shared/agent-accounts/codex/codex-profiles'

export function codexProfileCatalog(
  accountHome: AgentSessionAccountHome,
  resolveProfiles?: () => readonly CodexProfile[]
) {
  const profileId = boundCodexProfileId(accountHome)
  if (!profileId) {
    return undefined
  }
  const profile = requireCodexProfile({ codexProfiles: resolveProfiles?.() }, profileId)
  const { model } = profile
  const models = codexProfileModels(profile)
  return {
    identity: { profileId, model, models },
    inputStamp: JSON.stringify([profileId, models]),
    run: async (): Promise<AgentModelCatalogSuccess> => ({
      origin: 'probe',
      models: models.map((id) => ({
        id,
        label: id,
        isDefault: id === model,
        efforts: [],
        effortsKnown: false
      })),
      configured: { model },
      complete: true,
      accountKnown: true
    })
  }
}
