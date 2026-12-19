export function larkConnectorOn(): boolean {
  return true
}

export function onLarkConnectorSwitched(_listener: (on: boolean) => void): () => void {
  return () => {}
}
