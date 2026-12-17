// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import type { NativeChatTextBlock } from '../../../../../../shared/native-chat/native-chat-types'
import { ProviderFrameRow } from './NativeChatProviderDetails'

// What the host writes for an unmodeled Claude content part: no tone, no presentation.
function fallbackRow(text: string): NativeChatTextBlock {
  return {
    type: 'text',
    text,
    providerFrame: {
      provider: 'claude',
      kind: 'message:assistant:content:new_feature',
      payload: { head: '{"type":"new_feature"}', byteLength: 22, digest: 'd', truncated: false }
    }
  }
}

afterEach(async () => {
  cleanup()
  await setRendererUiLanguage('en')
})

it("keeps any other provider-frame row's words", async () => {
  await setRendererUiLanguage('zh-Hant')
  render(<ProviderFrameRow block={fallbackRow('Claude used a new tool')} />)
  expect(screen.getByText('Claude used a new tool')).toBeTruthy()
})
