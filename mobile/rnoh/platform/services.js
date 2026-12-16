import { I18nManager, Platform, Vibration } from 'react-native'
import { isGenericMobileDeviceLabel } from '../../../src/shared/remote-runtime/pairing/mobile-device-label'
import { hostScopeKey } from '../../src/query/host-query-key'
import { shell } from '../crypto'
import { version } from '../package.json'

function deviceName() {
  for (const name of [shell.marketName(), Platform.constants?.Model]) {
    if (typeof name === 'string' && !isGenericMobileDeviceLabel(name)) {
      return name.trim()
    }
  }
  return Platform.isPad ? 'HarmonyOS Tablet' : 'HarmonyOS Phone'
}

export default { expoConfig: { version }, deviceName: deviceName() }
export const getLocales = () => [
  { languageTag: I18nManager.getConstants().localeIdentifier || 'en' }
]
export const triggerSelection = () => Vibration.vibrate(10)
export const triggerEdgeBump = triggerSelection
export const triggerMediumImpact = () => Vibration.vibrate(25)
export const triggerSuccess = triggerMediumImpact
export const triggerError = () => Vibration.vibrate(40)

export async function setStringAsync(value) {
  await shell.copy(value)
  return true
}
export const getStringAsync = () => shell.paste()

// Query results stay in the shared QueryClient for the life of the process.
export const restoreHomeQueries = async () => {}
export const keepNativeHostQueries = () => null
export function forgetNativeHostQueries(queryClient, hostId) {
  queryClient.removeQueries({ queryKey: hostScopeKey(hostId) })
}
