import WebSocket from 'ws'
import { CONNECTOR_WAKE_MAX_INBOUND_FRAME_BYTES } from '../../shared/legacy-contracts/connector-contract/src/wake-messages'
import { createRoutedWebSocketAgentSelector } from '../network/websocket-proxy-route'

const HANDSHAKE_TIMEOUT_MS = 15_000

const wakeSocketAgentFor = createRoutedWebSocketAgentSelector()

export const createConnectorWakeSocket = (url: string, headers: Record<string, string>) =>
  new WebSocket(url, {
    agent: wakeSocketAgentFor(url),
    headers,
    perMessageDeflate: false,
    handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
    maxPayload: CONNECTOR_WAKE_MAX_INBOUND_FRAME_BYTES
  })
