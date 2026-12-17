import { describe, expect, it } from 'vitest'
import {
  WINDOWS_REG_DWORD,
  WINDOWS_REG_EXPAND_SZ,
  type WindowsNativeRegistryModule
} from '../../windows/windows-native-registry'
import { WindowsUserPathRegistryReader } from './windows-user-path-registry'

function createRegistry(
  getRegistryKey: WindowsNativeRegistryModule['getRegistryKey']
): () => Promise<WindowsNativeRegistryModule> {
  return async () => ({
    HK: { CU: 0x80000001, LM: 0x80000002 },
    getRegistryKey
  })
}

describe('WindowsUserPathRegistryReader', () => {
  it('distinguishes an unreadable PATH from a missing value and retries after a failed read', async () => {
    let available = false
    const reader = new WindowsUserPathRegistryReader({
      platform: 'win32',
      registryLoader: createRegistry(() =>
        available
          ? {
              Path: { name: 'Path', type: WINDOWS_REG_EXPAND_SZ, value: '%USERPROFILE%\\bin' }
            }
          : null
      )
    })

    expect((await reader.read()).state).toBe('unknown')
    available = true
    expect(await reader.read()).toEqual({
      state: 'success',
      value: '%USERPROFILE%\\bin',
      expandable: true
    })

    const missingValue = new WindowsUserPathRegistryReader({
      platform: 'win32',
      registryLoader: createRegistry(() => ({}))
    })
    expect(await missingValue.read()).toEqual({ state: 'success', value: null, expandable: false })
  })

  it('does not treat unavailable or non-string registry data as an empty PATH', async () => {
    const nonWindows = new WindowsUserPathRegistryReader({ platform: 'darwin' })
    const unsupportedFormat = new WindowsUserPathRegistryReader({
      platform: 'win32',
      registryLoader: createRegistry(() => ({
        Path: { name: 'Path', type: WINDOWS_REG_DWORD, value: 42 }
      }))
    })
    const thrownRead = new WindowsUserPathRegistryReader({
      platform: 'win32',
      registryLoader: async () => {
        throw new Error('native load failure')
      }
    })
    for (const reader of [nonWindows, unsupportedFormat, thrownRead]) {
      expect((await reader.read()).state).toBe('unknown')
    }
  })
})
