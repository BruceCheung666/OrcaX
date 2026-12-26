import type { SkillSourceKind } from '../../../../../shared/skills/discovery/skills'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

// Repo-scoped roots also include folder workspaces; call them Workspace consistently with eligibility copy.
export function sourceKindLabel(kind: SkillSourceKind, t: Translate = translate): string {
  switch (kind) {
    case 'home':
      return t('auto.components.skills.sourceKind.home', 'Home')
    case 'repo':
      return t('auto.components.skills.sourceKind.workspace', 'Workspace')
    case 'bundled':
      return t('auto.components.skills.sourceKind.bundled', 'Bundled')
    case 'library':
      return t('skillLibrary.title', 'OrcaX skill library')
    case 'plugin':
      return t('auto.components.skills.sourceKind.plugin', 'Plugin')
  }
}

export function skillCountLabel(count: number, t: Translate = translate): string {
  return t('auto.components.skills.count.skill', '{{count}} skills', {
    count,
    defaultValue_one: '{{count}} skill'
  })
}

export function sourceCountLabel(count: number, t: Translate = translate): string {
  return t('auto.components.skills.count.source', '{{count}} sources', {
    count,
    defaultValue_one: '{{count}} source'
  })
}

export function resultCountLabel(count: number, t: Translate = translate): string {
  return t('auto.components.skills.count.result', '{{count}} results', {
    count,
    defaultValue_one: '{{count}} result'
  })
}

export function selectedCountLabel(count: number, t: Translate = translate): string {
  return t('auto.components.skills.count.selected', '{{count}} selected', { count })
}
