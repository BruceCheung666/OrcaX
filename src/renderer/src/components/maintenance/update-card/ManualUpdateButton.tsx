import { getReleaseNotesUrlForVersion } from '#shared/updater/release-channel'
import { Button } from '../../ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'

export function ManualUpdateButton({ version }: { version: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      type="button"
      size="sm"
      title={t(
        'updates.manualInstallHint',
        'Download the installer for your device from GitHub Releases.'
      )}
      onClick={() =>
        openAppHttpLink(getReleaseNotesUrlForVersion(version), { destination: 'system' })
      }
    >
      {t('updates.installManually', 'Install manually')}
    </Button>
  )
}
