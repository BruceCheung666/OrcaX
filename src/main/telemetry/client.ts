import type { EventName, EventProps } from '../../shared/telemetry/telemetry-event-classification'

// Shared feature hooks can check admission, but this client has no queue or transport.
export function isTelemetryEnabled(): boolean {
  return false
}

export function track<N extends EventName>(_name: N, _props: EventProps<N>): boolean {
  return false
}
