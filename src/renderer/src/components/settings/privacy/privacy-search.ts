import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'

export const PRIVACY_DIAGNOSTICS_ANCHOR = 'privacy-diagnostics'

export const getPrivacyPaneSearchEntries = createLocalizedCatalog(() => [
  {
    targetSectionId: PRIVACY_DIAGNOSTICS_ANCHOR,
    title: translate('settings.localDiagnostics.log', 'Local diagnostic logs'),
    description: translate(
      'settings.localDiagnostics.details',
      'Export up to 30 minutes of redacted logs and the latest freeze report, if available.'
    ),
    keywords: [
      translate('settings.localDiagnostics.export', 'Export diagnostics'),
      translate('settings.localDiagnostics.title', 'Privacy & diagnostics'),
      translate(
        'settings.localDiagnostics.description',
        'Logs stay on this device. No usage statistics or diagnostic reports are uploaded.'
      )
    ]
  }
])
