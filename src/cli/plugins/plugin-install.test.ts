import { describe, expect, it } from 'vitest'
import { cliErrorExitCode } from '../output/cli-exit-code'
import { RuntimeClientError, RuntimeRpcFailureError } from '../runtime/connection/types'
import { PLUGIN_INSTALL_HANDLERS } from './plugin-install'

const UPDATED = {
  status: 'updated',
  pluginKey: 'acme.good',
  version: '1.1.0',
  previousVersion: '1.0.0',
  approval: 'kept',
  source: {
    kind: 'git',
    official: false,
    publisher: 'acme',
    repository: 'github.com/acme/good',
    url: 'https://github.com/acme/good.git',
    ref: 'v1.1.0',
    commit: 'd'.repeat(40),
    path: null,
    catalog: null
  }
}
const UP_TO_DATE = {
  status: 'up-to-date',
  pluginKey: 'acme.same',
  version: '2.0.0',
  reason: 'No version newer than 2.0.0.'
}
const PINNED = { status: 'pinned', pluginKey: 'acme.pin', version: '3.0.0', reason: 'Pinned.' }
const FAILED = { pluginKey: 'acme.bad', code: 'git_auth_failed', message: 'auth\ndetail' }

function updateAll(call: () => Promise<unknown>) {
  return PLUGIN_INSTALL_HANDLERS['plugin update']({
    flags: new Map([['all', true]]),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: update --all uses only client.call, supplied here.
    client: { call } as never,
    cwd: '/',
    json: false,
    rawArgs: ['plugin', 'update', '--all']
  }).then(
    () => null,
    (failure: unknown) => failure
  )
}

describe('plugin update --all', () => {
  it('keeps partial update results when a plugin fails', async () => {
    const result = { updates: [UPDATED, UP_TO_DATE, PINNED], approvals: [], failed: [FAILED] }
    const error = await updateAll(async () => ({ result }))

    expect(error).toBeInstanceOf(RuntimeClientError)
    if (!(error instanceof RuntimeClientError)) {
      return
    }
    expect(cliErrorExitCode(error, ['plugin', 'update'])).toBe(1)
    expect(error.code).toBe('plugin_install_failed')
    expect(error.data).toMatchObject({ updates: result.updates, failed: [FAILED] })
  })

  it('binds approval to the requested plugin and never to the failed retry', async () => {
    const approvals = [{ pluginKey: 'acme.wants', approvalFingerprint: 'ap1-x' }]
    const error = await updateAll(async () => {
      throw new RuntimeRpcFailureError({
        id: '1',
        ok: false,
        error: {
          code: 'approval_required',
          message: '1 plugin update(s) need approval before they install:',
          data: {
            updates: [UPDATED],
            approvals,
            failed: [FAILED],
            nextSteps: ['Confirm with your user first.', 'To approve acme.wants, run: host form']
          }
        },
        _meta: { runtimeId: 'runtime' }
      })
    })

    expect(error).toBeInstanceOf(RuntimeClientError)
    if (!(error instanceof RuntimeClientError)) {
      return
    }
    expect(cliErrorExitCode(error, ['plugin', 'update'])).toBe(3)
    expect(error.data).toMatchObject({
      updates: [UPDATED],
      approvals,
      failed: [FAILED],
      nextSteps: [
        expect.stringMatching(/\borcax plugin update acme\.bad$/),
        expect.any(String),
        expect.stringMatching(/\borcax plugin update acme\.wants --approve ap1-x$/)
      ]
    })
  })
})
