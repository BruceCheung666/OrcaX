import { hostname } from 'node:os'
import type { OrcaSignInServer } from '../../shared/bots/host-orca-sign-in'

/** Host name used by setup cards on a headless server. */
export function orcaSignInServer(runtime: { servesWithoutWindow(): boolean }): OrcaSignInServer {
  return runtime.servesWithoutWindow() ? hostname().slice(0, 256) : null
}
