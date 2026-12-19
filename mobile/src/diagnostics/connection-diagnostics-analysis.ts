import { isTailscaleEndpoint } from '../../../src/shared/remote-runtime/remote-runtime-tailscale-hint'
import { translate, type Translate } from '../i18n/mobile-i18n'
import type {
  ConnectionLogEntry,
  MobileConnectionDiagnosticPath
} from './connection/connection-log-types'
import type { ConnectionState } from '../transport/connection/connection-state'

export type ConnectionDiagnosis = {
  likelyCause: string
  nextStep: string
}

function makeDiagnosis(likelyCause: string, nextStep: string): ConnectionDiagnosis {
  return { likelyCause, nextStep }
}

type DiagnoseConnectionArgs = {
  endpoint: string
  state: ConnectionState
  activePath?: MobileConnectionDiagnosticPath
  pendingPath?: MobileConnectionDiagnosticPath | null
  entries: readonly ConnectionLogEntry[]
}

export function diagnoseConnection(
  args: DiagnoseConnectionArgs,
  t: Translate = translate
): ConnectionDiagnosis {
  if (args.state === 'connected') {
    return makeDiagnosis(
      args.activePath
        ? t('diagnostics.analysis.healthyViaPath', 'Connection is healthy via {{path}}.', {
            path: formatPath(args.activePath, t)
          })
        : t('diagnostics.analysis.healthy', 'Connection is healthy.'),
      t('diagnostics.analysis.noActionNeeded', 'No action needed.')
    )
  }
  const selected = selectDiagnosticFailure(args.entries)
  const failure = selected?.entry
  const evidence = failure ? diagnosticEvidence(failure) : ''
  const diagnosis = diagnoseFailure(args, failure, evidence, t)
  if (!selected?.staleSince) {
    return diagnosis
  }
  const boundary =
    selected.staleSince === 'network-changed'
      ? t('diagnostics.analysis.boundaryNetworkChanged', 'the last network change')
      : t('diagnostics.analysis.boundaryAppResumed', 'the app last resumed')
  return makeDiagnosis(
    t('diagnostics.analysis.beforeBoundary', 'Before {{boundary}}: {{likelyCause}}', {
      boundary,
      likelyCause: diagnosis.likelyCause
    }),
    diagnosis.nextStep
  )
}

function diagnoseFailure(
  args: DiagnoseConnectionArgs,
  failure: ConnectionLogEntry | undefined,
  evidence: string,
  t: Translate
): ConnectionDiagnosis {
  if (failure?.code === 'suspended-dial') {
    return makeDiagnosis(
      t(
        'diagnostics.analysis.suspendedDial',
        'Connection deadline delivery was delayed; the app may have been suspended.'
      ),
      t(
        'diagnostics.analysis.suspendedDialNextStep',
        'Orca is re-dialing to check the connection. Keep the app open while it retries.'
      )
    )
  }

  if (/liveness-timeout|liveness timeout|connection health check failed/i.test(evidence)) {
    const path = t('diagnostics.analysis.connectedHost', 'The connected host')
    return makeDiagnosis(
      t(
        'diagnostics.analysis.livenessTimeout',
        '{{path}} stopped answering authenticated health checks.',
        { path }
      ),
      t(
        'diagnostics.analysis.livenessTimeoutNextStep',
        'Orca closed the stale session and started recovery.'
      )
    )
  }

  if (/authentication-rejected|unauthorized|pairing may be revoked/i.test(evidence)) {
    return makeDiagnosis(
      t(
        'diagnostics.analysis.authRejected',
        'The desktop rejected this device during authentication.'
      ),
      t(
        'diagnostics.analysis.authRejectedNextStep',
        'Confirm the device is still paired; pair it again if the rejection repeats.'
      )
    )
  }

  if (/connect-timeout|websocket connect timeout/i.test(evidence)) {
    return makeDiagnosis(
      isTailscaleEndpoint(args.endpoint)
        ? t(
            'diagnostics.analysis.tailscaleTimeout',
            'The saved Tailscale endpoint did not answer before the connection timeout.'
          )
        : t(
            'diagnostics.analysis.directTimeout',
            'The saved direct endpoint did not answer before the connection timeout.'
          ),
      t(
        'diagnostics.analysis.checkNetworkAndDesktop',
        'Check the local/VPN network and confirm the desktop is awake.'
      )
    )
  }

  if (/handshake-timeout|handshake timeout/i.test(evidence)) {
    return makeDiagnosis(
      t(
        'diagnostics.analysis.handshakeTimeout',
        'The endpoint opened, but the encrypted Orca handshake did not finish.'
      ),
      t(
        'diagnostics.analysis.handshakeTimeoutNextStep',
        'Confirm the desktop is running a compatible Orca version and retry.'
      )
    )
  }

  return makeDiagnosis(
    t(
      'diagnostics.analysis.unknown',
      'No single failure cause can be determined from the recorded events.'
    ),
    t(
      'diagnostics.analysis.unknownNextStep',
      'Run diagnostics and copy the report again after the next connection attempt.'
    )
  )
}

// Prefer current-window failures, then mark older evidence stale; frequent iOS resumes must not erase the only known cause.
function selectDiagnosticFailure(
  entries: readonly ConnectionLogEntry[]
): { entry: ConnectionLogEntry; staleSince: ResumeBoundary | null } | undefined {
  const sessionStart = entries.findLastIndex(isSessionBoundary) + 1
  const sinceSession = entries.slice(sessionStart)
  const boundaryIndex = sinceSession.findLastIndex(isResumeBoundary)
  const current = newestFailure(sinceSession.slice(boundaryIndex + 1))
  if (current) {
    return { entry: current, staleSince: null }
  }
  const stale = newestFailure(sinceSession.slice(0, boundaryIndex + 1))
  const boundary = sinceSession[boundaryIndex]?.code
  return stale && isResumeBoundaryCode(boundary)
    ? { entry: stale, staleSince: boundary }
    : undefined
}

function newestFailure(entries: readonly ConnectionLogEntry[]): ConnectionLogEntry | undefined {
  return entries.findLast(isDiagnosticFailure)
}

function isSessionBoundary(entry: ConnectionLogEntry): boolean {
  return (
    entry.code === 'client-session-started' ||
    entry.code === 'direct-connected' ||
    entry.message === 'Authenticated'
  )
}

type ResumeBoundary = 'app-resumed' | 'network-changed'

function isResumeBoundaryCode(code: ConnectionLogEntry['code']): code is ResumeBoundary {
  return code === 'app-resumed' || code === 'network-changed'
}

function isResumeBoundary(entry: ConnectionLogEntry): boolean {
  return isResumeBoundaryCode(entry.code)
}

function diagnosticEvidence(entry: ConnectionLogEntry): string {
  return `${entry.code ?? ''} ${entry.message} ${entry.detail ?? ''}`
}

function isDiagnosticFailure(entry: ConnectionLogEntry): boolean {
  if (entry.code === 'native-render-failed') {
    return false
  }
  return /suspended-dial|liveness-timeout|liveness timeout|connection health check failed|authentication-rejected|unauthorized|pairing may be revoked|connect-timeout|websocket connect timeout|handshake-timeout|handshake timeout/i.test(
    diagnosticEvidence(entry)
  )
}

function formatPath(path: MobileConnectionDiagnosticPath, t: Translate): string {
  return path === 'tailscale'
    ? t('diagnostics.analysis.pathTailscaleDirect', 'Tailscale/direct')
    : t('diagnostics.analysis.pathLanDirect', 'LAN/direct')
}
