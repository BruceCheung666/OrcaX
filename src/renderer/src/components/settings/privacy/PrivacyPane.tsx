import { useEffect, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { toast } from 'sonner'
import type { DiagnosticsStatusPayload } from '../../../../../preload/api/diagnostics/diagnostics-api'
import { formatBytes } from '../../../../../shared/text/format-bytes'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { PRIVACY_DIAGNOSTICS_ANCHOR } from './privacy-search'

export function PrivacyPane(): React.JSX.Element {
  const t = useTranslate()
  const [status, setStatus] = useState<DiagnosticsStatusPayload | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [exporting, setExporting] = useState(false)

  useEffect(() => {
    let active = true
    void window.api.diagnostics.getStatus().then(
      (next) => {
        if (active) {
          setStatus(next)
        }
      },
      () => {
        if (active) {
          setUnavailable(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [])

  async function exportLogs(): Promise<void> {
    setExporting(true)
    try {
      if (await window.api.diagnostics.exportBundle()) {
        toast.success(t('settings.localDiagnostics.saved', 'Diagnostics saved'))
      }
    } catch {
      toast.error(t('settings.localDiagnostics.failed', 'Could not export diagnostics'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <SettingsGroup id={PRIVACY_DIAGNOSTICS_ANCHOR}>
      <div
        data-settings-row=""
        className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2"
      >
        <div className="flex min-w-0 grow basis-56 items-start gap-2.5">
          <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-medium">
              {t('settings.localDiagnostics.log', 'Local diagnostic logs')}
            </div>
            {status?.localFileEnabled ? (
              <>
                <p className="text-xs text-muted-foreground">
                  {t(
                    'settings.localDiagnostics.details',
                    'Export up to 30 minutes of redacted logs and the latest freeze report, if available.'
                  )}
                </p>
                <p className="select-text break-all font-mono text-xs text-muted-foreground">
                  {status.traceFilePath} · {formatBytes(status.traceFamilySize)}
                </p>
              </>
            ) : status || unavailable ? (
              <p className="text-xs text-muted-foreground">
                {status?.disabledReason
                  ? t(
                      'settings.localDiagnostics.disabled',
                      'Local diagnostics are disabled by the environment.'
                    )
                  : t(
                      'settings.localDiagnostics.unavailable',
                      'Local diagnostics are unavailable here.'
                    )}
              </p>
            ) : null}
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => void exportLogs()}
          disabled={!status?.localFileEnabled || exporting}
        >
          <Download className="size-4" />
          {exporting
            ? t('settings.localDiagnostics.exporting', 'Exporting…')
            : t('settings.localDiagnostics.export', 'Export diagnostics')}
        </Button>
      </div>
    </SettingsGroup>
  )
}
