import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import {
  clearRemoteRuntimeOneLink,
  remoteRuntimeOneLinkLocallyDisabled,
  remoteRuntimeOneLinkTestSwitchOn,
  setRemoteRuntimeOneLink
} from '../../../../shared/remote-runtime/control/remote-runtime-one-link'
import { isRuntimeRelayEndpoint } from '../../../../shared/remote-runtime/pairing/runtime-relay-endpoint'
import type { RemoteRuntimeSharedControlConnection } from '../../../../shared/remote-runtime/control/remote-runtime-shared-control-connection'
import type { PairedRuntimeConnection } from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import { RUNTIME_BINARY_CHANNELS_CAPABILITY } from '../../../../shared/remote-runtime/protocol/runtime-binary-channel'
import { isWslOrcadEnvironmentId } from '../../../wsl/orcad/wsl-orcad-environment-id'

export function remoteRuntimeOneLinkAllowed(
  environmentId: string,
  connection: PairedRuntimeConnection
): boolean {
  if (remoteRuntimeOneLinkLocallyDisabled()) {
    return false
  }
  if (connection.credential.kind === 'device-key' || isRuntimeRelayEndpoint(connection.endpoint)) {
    return false
  }
  return remoteRuntimeOneLinkTestSwitchOn() && !isWslOrcadEnvironmentId(environmentId)
}

/**
 * After each verified status: a host that takes binary channels gets one link for everything,
 * when one-link mode is allowed; otherwise its streams and one-shot calls keep sockets of their own.
 */
export function noteOneLinkHostCapabilities(
  environmentId: string,
  pairedConnection: PairedRuntimeConnection,
  hostCapabilities: readonly string[] | undefined,
  control: () => RemoteRuntimeSharedControlConnection
): void {
  const oneLink =
    remoteRuntimeOneLinkAllowed(environmentId, pairedConnection) &&
    (hostCapabilities?.includes(RUNTIME_BINARY_CHANNELS_CAPABILITY) ?? false)
  setRemoteRuntimeOneLink(environmentId, pairedConnection, oneLink ? control : null)
}

export function requireDirectConnection(connection: PairedRuntimeConnection): void {
  if (
    isRuntimeRelayEndpoint(connection.endpoint) ||
    connection.credential.kind === 'device-key' ||
    connection.credential.teammateView
  ) {
    throw new RemoteRuntimeClientError(
      'invalid_argument',
      'Pair this host using a direct address or SSH.'
    )
  }
}

export function releaseRemoteRuntimeOneLink(environmentId: string): void {
  clearRemoteRuntimeOneLink(environmentId)
  releaseListeners.forEach((listener) => listener(environmentId))
}

const releaseListeners = new Set<(environmentId: string) => void>()

export function onRemoteRuntimeOneLinkReleased(listener: (environmentId: string) => void): void {
  releaseListeners.add(listener)
}
