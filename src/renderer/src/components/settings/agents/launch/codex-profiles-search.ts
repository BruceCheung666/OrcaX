import { translate } from '@/i18n/i18n'

export function getCodexProfilesSearchEntry() {
  return {
    targetSectionId: 'agents-codex-profiles',
    title: translate('settings.agents.codexProfiles.title', 'Codex profiles'),
    description: translate(
      'settings.agents.codexProfiles.description',
      'Choose a Responses API provider in New agent. Each profile has its own history. Codex keeps using your selected ChatGPT account.'
    ),
    keywords: [
      'Codex',
      'Responses API',
      'CODEX_HOME',
      'API key',
      translate('settings.agents.codexProfiles.url', 'Provider base URL')
    ]
  }
}
