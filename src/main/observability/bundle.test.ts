import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { collectBundle } from './bundle'

it('redacts nested secrets, identity and paths from every source in the local export', () => {
  const directory = mkdtempSync(join(tmpdir(), 'orcax-export-'))
  try {
    const traceFilePath = join(directory, 'trace.ndjson')
    const daemonLogFilePath = join(directory, 'daemon.ndjson')
    const context = {
      installId: 'private-installation',
      entries: [{ token: 'private-token', cwd: '/Users/private/work', exit: 42 }]
    }
    writeFileSync(traceFilePath, `${JSON.stringify({ name: 'trace', context })}\n`)
    writeFileSync(daemonLogFilePath, `${JSON.stringify({ name: 'daemon', context })}\n`)
    const { payload } = collectBundle({
      traceFilePath,
      daemonLogFilePath,
      nativeHangRecord: { name: 'freeze', context },
      maxFiles: 2,
      appVersion: '1.0.0',
      platform: 'linux',
      arch: 'x64',
      osRelease: 'test'
    })
    const records = payload
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line))
    const redacted = { entries: [{ cwd: '[redacted:path]', exit: 42 }] }
    expect(records.slice(1)).toEqual([
      { name: 'freeze', context: redacted },
      { name: 'trace', context: redacted },
      { name: 'daemon', context: redacted }
    ])
    expect(payload).not.toContain('private')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
