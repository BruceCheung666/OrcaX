import { describe, expect, it } from 'vitest'
import {
  AGENT_SESSION_STREAMED_TEXT_TRUNCATION_MARKER,
  appendWithinUtf8ByteLimit
} from './agent-session-delta-prefix'

describe('appendWithinUtf8ByteLimit', () => {
  it('keeps a surrogate pair split across chunks whole when it truncates', () => {
    const markerBytes = Buffer.byteLength(AGENT_SESSION_STREAMED_TEXT_TRUNCATION_MARKER)
    const next = appendWithinUtf8ByteLimit(
      ['ab\uD83D'],
      5,
      `\uDE00${'x'.repeat(40)}`,
      43,
      markerBytes + 10
    )
    expect(next.chunks).toEqual([`ab😀xxxx${AGENT_SESSION_STREAMED_TEXT_TRUNCATION_MARKER}`])
    expect(next.retainedBytes).toBe(markerBytes + 10)
    const lone = appendWithinUtf8ByteLimit(
      ['\uD83D'],
      3,
      `😀${'x'.repeat(40)}`,
      44,
      markerBytes + 7
    )
    expect(lone.chunks).toEqual([`\uFFFD😀${AGENT_SESSION_STREAMED_TEXT_TRUNCATION_MARKER}`])
  })

  it('omits a partial UTF-8 character before the truncation marker', () => {
    const marker = AGENT_SESSION_STREAMED_TEXT_TRUNCATION_MARKER
    const bytes = Buffer.byteLength(marker)
    const delta = `中文${'x'.repeat(50)}`
    const next = appendWithinUtf8ByteLimit([], 0, delta, Buffer.byteLength(delta), bytes + 5)
    expect(next).toEqual({ chunks: [`中${marker}`], retainedBytes: bytes + 3, truncated: true })
  })
})
