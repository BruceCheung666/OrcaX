import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

export function getCodexProfilesSearchEntry() {
  return {
    targetSectionId: 'agents-codex-profiles',
    title: translate('settings.agents.codexProfiles.title', 'Codex profiles'),
    description: translate(
      'settings.agents.codexProfiles.description',
      'Choose a Responses API provider in New agent. Each profile has its own history. Codex keeps using your selected ChatGPT account.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.lib.agent.catalog.760bc6883d', 'Codex'),
      ...translateSearchKeyword(
        'settings.agents.codexProfiles.directory',
        'Codex home on this host',
        { aliases: ['CODEX_HOME'] }
      ),
      ...translateSearchKeyword(
        'settings.agents.codexProfiles.key',
        'API key environment variable',
        { aliases: ['API key'] }
      ),
      ...translateSearchKeyword('settings.agents.codexProfiles.url', 'Provider base URL', {
        aliases: ['Responses API']
      })
    ]
  }
}
