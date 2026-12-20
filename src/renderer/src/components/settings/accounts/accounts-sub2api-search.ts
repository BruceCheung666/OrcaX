import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

export const ACCOUNTS_SUB2API_SECTION_ID = 'accounts-sub2api'

export const getAccountsSub2ApiSearchEntries = createLocalizedCatalog(() => [
  {
    targetSectionId: ACCOUNTS_SUB2API_SECTION_ID,
    title: translate('sub2api.title', 'Sub2API usage'),
    description: translate(
      'sub2api.description',
      'Track wallets, key quotas and subscriptions across Sub2API sites.'
    ),
    keywords: translate(
      'sub2api.keywords',
      'Sub2API,API key,subscription,wallet,balance,quota,usage,5h,1d,7d'
    ).split(',')
  }
])
