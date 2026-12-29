import AsyncStorage from '@react-native-async-storage/async-storage'
import { expect, it, vi } from 'vitest'
import { mobileNativeChatScopeKey } from '../../conversation/mobile-native-chat-scope-key'
import { readMobileNativeChatOfflineSends } from '../delivery/mobile-native-chat-offline-sends'
import { loadMobileNativeChatDrafts } from './mobile-native-chat-draft-persistence'
import { pruneMobileNativeChatTabDrafts } from './mobile-native-chat-draft-store'

vi.mock('@react-native-async-storage/async-storage', async () => {
  const { createInMemoryAsyncStorage } =
    await import('../../../../test-support/in-memory-async-storage')
  return { default: createInMemoryAsyncStorage() }
})

it('keeps same-ID Codex queues on their execution hosts when a mirrored tab closes', async () => {
  const targetSelection = { agent: 'codex-third-party', codexProviderId: 'team' }
  const draft = (text: string) => ({
    hostScoped: true,
    text: '',
    queued: [{ text, targetSelection }]
  })
  await AsyncStorage.setItem(
    'orca:terminalDrafts:desktop:folder%3Aproject',
    JSON.stringify({
      chatDrafts: {
        tab: draft('local'),
        '@exec/runtime%3Awest/tab': draft('west'),
        '@exec/runtime%3Aeast/tab': draft('east')
      }
    })
  )
  await loadMobileNativeChatDrafts('desktop', 'folder:project', 'runtime:east')
  const queued = (host?: string) =>
    readMobileNativeChatOfflineSends(
      mobileNativeChatScopeKey('desktop', 'folder:project', 'tab', host)
    ).map((message) => [message.text, message.targetSelection?.codexProviderId])
  expect(queued('runtime:east')).toEqual([['east', 'team']])
  pruneMobileNativeChatTabDrafts('desktop', 'folder:project', [], [], 'runtime:east')
  expect(queued('runtime:east')).toEqual([])
  expect(queued('runtime:west')).toEqual([['west', 'team']])
  expect(queued()).toEqual([['local', 'team']])
})
