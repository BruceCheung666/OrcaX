import type { ConnectorAccessRequest } from '../../../shared/connector-bot-access-contract'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

/** A request as a host listed it: answered on that host, for that host's bot. */
export type HostAccessRequest = ConnectorAccessRequest & { hostId: ExecutionHostId }
