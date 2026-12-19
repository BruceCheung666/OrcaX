export const TELEGRAM_CONNECTOR_ENV = 'ORCA_TELEGRAM_CONNECTOR'

export function isTelegramConnectorEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}
): boolean {
  const raw = env[TELEGRAM_CONNECTOR_ENV]?.trim().toLowerCase()
  return raw !== '0' && raw !== 'false'
}

export function telegramConnectorOn(): boolean {
  return isTelegramConnectorEnabled()
}

export function onTelegramConnectorSwitched(_listener: (on: boolean) => void): () => void {
  return () => {}
}
