import { orcaxServices } from '#shared/app-lifecycle/identity/orcax-services'

export function orcaXCommandEnabled(key: string): boolean {
  if (key === 'auth' || key.startsWith('auth ')) {
    return orcaxServices.accounts
  }
  if (key === 'skills share' || key === 'artifacts' || key.startsWith('artifacts ')) {
    return orcaxServices.cloudSharing
  }
  if (/^(?:webhooks|slack|discord)(?: |$)/.test(key)) {
    return orcaxServices.hostedConnectors
  }
  return true
}
