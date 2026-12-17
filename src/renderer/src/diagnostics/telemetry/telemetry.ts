import type {
  EventName,
  EventProps
} from '../../../../shared/telemetry/telemetry-event-classification'

// Keep typed call sites inert. Usage events never cross the renderer boundary.
export function track<N extends EventName>(_name: N, _props: EventProps<N>): void {}
