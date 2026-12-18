import { getAppEnvironment } from '../../../../shared/app-lifecycle/app-environment'
import { DECLARE_ORCA_ACCOUNT_METHOD } from '../../../../shared/remote-runtime/pairing/paired-desktop-account-contract'
import type { RuntimeRpcResponse } from '../../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { pairedDesktopInstanceId } from './paired-desktop-instance-id'
const DECLARE_TIMEOUT_MS = 10_000

type ControlRequest = (
  method: string,
  params: unknown,
  timeoutMs: number
) => Promise<RuntimeRpcResponse<unknown>>

export function declarePairedDesktopAccount(request: ControlRequest): void {
  const userData = getAppEnvironment().getPath('userData')
  void pairedDesktopInstanceId(userData)
    .then((clientInstanceId) =>
      request(DECLARE_ORCA_ACCOUNT_METHOD, { account: null, clientInstanceId }, DECLARE_TIMEOUT_MS)
    )
    .catch(() => {
      // A socket that dropped before the answer declares again on its next ready.
    })
}
