import { asset } from '@kit.AssetStoreKit'
import { util } from '@kit.ArkTS'
import { BusinessError } from '@kit.BasicServicesKit'

export async function credential(slot: number, operation: string, value: string): Promise<string> {
  if (!Number.isInteger(slot) || slot < 0 || slot >= 8) throw new Error('Invalid host')
  const encoder = new util.TextEncoder()
  const query: asset.AssetMap = new Map()
  query.set(asset.Tag.ALIAS, encoder.encodeInto('orca.mobile.direct.' + slot))
  try {
    if (operation === 'save') {
      query.set(asset.Tag.SECRET, encoder.encodeInto(value))
      query.set(asset.Tag.ACCESSIBILITY, asset.Accessibility.DEVICE_UNLOCKED)
      query.set(asset.Tag.CONFLICT_RESOLUTION, asset.ConflictResolution.OVERWRITE)
      await asset.add(query)
      return ''
    }
    if (operation === 'remove') {
      await asset.remove(query)
      return ''
    }
    if (operation !== 'read') throw new Error('Invalid operation')
    query.set(asset.Tag.RETURN_TYPE, asset.ReturnType.ALL)
    const rows = await asset.query(query)
    if (!rows.length) return ''
    const secret = rows[0].get(asset.Tag.SECRET) as Uint8Array
    return util.TextDecoder.create('utf-8').decodeToString(secret)
  } catch (error) {
    if (operation !== 'save' && (error as BusinessError).code === asset.ErrorCode.NOT_FOUND) return ''
    throw new Error('Secure storage unavailable')
  }
}
