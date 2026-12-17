import { useCallback } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import type { CrashReportRecord } from '../../../../shared/crash-reporting/crash-reporting'

export const CRASH_REPORT_COPY_FAILURE_TOAST_ID = 'crash-report-copy-failure'

function showCopyFailure(description?: string): void {
  toast.error(
    translate(
      'auto.components.crash.report.copy.copyFailed',
      'Crash report details could not be copied.'
    ),
    {
      id: CRASH_REPORT_COPY_FAILURE_TOAST_ID,
      ...(description ? { description } : {}),
      duration: Infinity,
      dismissible: true
    }
  )
}

export function useCrashReportCopy(
  report: CrashReportRecord | null,
  notes: string
): () => Promise<void> {
  return useCallback(async () => {
    try {
      const result = await window.api.crashReports.copyLatestDiagnostics({
        ...(report ? { reportId: report.id } : {}),
        notes
      })
      if (!result.ok) {
        showCopyFailure(result.error)
        return
      }
      toast.dismiss(CRASH_REPORT_COPY_FAILURE_TOAST_ID)
      toast.success(
        translate(
          'auto.components.crash.report.CrashReportDialog.8b8473c544',
          'Crash report copied.'
        )
      )
    } catch (error) {
      console.error('Failed to copy crash report details:', error)
      showCopyFailure()
    }
  }, [report, notes])
}
