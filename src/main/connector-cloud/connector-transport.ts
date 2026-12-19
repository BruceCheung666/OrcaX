import type { z } from 'zod'
import type { ConnectorFailure, ConnectorRequest, ConnectorResult } from './connector-cloud-request'

export type ConnectorWakeTokenResult = { token: string } | 'none' | 'failed'

export type ConnectorCallObserver = {
  callStarted(): void
  callSettled(): void
  /** `renewal`: the second request, after a 401 and a fresh token. */
  requestStarted(renewal: boolean): void
  requestSettled(status: number | 'network' | 'aborted'): void
  /** The call sent nothing more because no token could be minted. */
  noRequest(reason: 'token'): void
}

export type ConnectorCallOptions = Pick<ConnectorRequest, 'method' | 'timeoutMs' | 'signal'> & {
  requests?: ConnectorCallObserver | undefined
  /** The caller's authority to send, checked again after each token wait. */
  beforeSend?: () => ConnectorFailure | undefined
  /** Proactive background poll/hello calls defer token renewal while the system is suspended. */
  background?: boolean
}

export type ConnectorAccountTransport = {
  call<TSchema extends z.ZodType>(
    path: string,
    body: unknown,
    schema: TSchema,
    options?: ConnectorCallOptions
  ): Promise<ConnectorResult<z.infer<TSchema>>>
  wakeToken(renew: boolean): Promise<ConnectorWakeTokenResult>
}
