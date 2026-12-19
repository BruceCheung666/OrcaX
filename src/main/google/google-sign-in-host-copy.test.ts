import { describe, expect, it, vi } from 'vitest'
import { matchesHostCopy } from '../../shared/host-copy/host-copy'
import { HostCopyError } from '../../shared/host-copy/host-copy-error'
import { serveLoopbackCallback } from '../orca-profiles/cloud-auth/loopback-callback'

const { run } = vi.hoisted(() => ({ run: vi.fn() }))
vi.mock('./google-sign-in-run', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runGoogleSignIn: run
}))
vi.mock('./google-credential-store', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  resolveGoogleDefaultAccount: async () => null
}))

import { GoogleConnect } from './google-connect'

describe('Google sign-in host copy', () => {
  it('recognizes uncoded expiry from both generations of host and rejects unrelated failures', () => {
    expect(
      matchesHostCopy('The Google sign-in expired. Start again in Orca.', 'googleSignInExpired')
    ).toBe(true)
    expect(
      matchesHostCopy('The Google sign-in expired. Start again in OrcaX.', 'googleSignInExpired')
    ).toBe(true)
    expect(
      matchesHostCopy('The Google sign-in failed. Start again in OrcaX.', 'googleSignInExpired')
    ).toBe(false)
  })

  it('rejects a loopback wait with the error a maker returns, and a sentence as a plain Error', async () => {
    const serve = (cancelled: string | (() => Error)) =>
      serveLoopbackCallback<string>({
        path: '/callback',
        timeoutMs: 1_000,
        signal: AbortSignal.abort(),
        errors: { timeout: 't', cancelled, unavailable: 'u', failed: 'f' },
        read: () => ({ kind: 'accept', value: 'v' }),
        onListening: () => {},
        successPage: 'ok'
      })
    const coded = await serve(() => new HostCopyError('googleSignInCancelled')).catch(
      (error: unknown) => error
    )
    expect(coded).toBeInstanceOf(HostCopyError)
    expect(coded).toMatchObject({
      message: 'The Google sign-in was cancelled.',
      data: { hostCopy: { code: 'googleSignInCancelled' } }
    })
    const plain = await serve('Cancelled.').catch((error: unknown) => error)
    expect(plain).not.toBeInstanceOf(HostCopyError)
    expect(plain).toMatchObject({ message: 'Cancelled.' })
  })

  it('sends a coded failure on the wire with its English', async () => {
    const error = new HostCopyError('googleSignInNetwork')
    run.mockRejectedValue(error)
    const google = new GoogleConnect({ client: () => null })
    const started = await google.startSignIn('phone-1', { services: ['gmail'], openBrowser: false })
    let status = started
    while (status.phase !== 'failed') {
      status = await google.waitSignIn('phone-1', started.flowId, status.revision)
    }
    expect(status).toMatchObject({
      error: error.message,
      errorCode: 'googleSignInNetwork'
    })
    expect(status).not.toHaveProperty('errorParams')
  })
})
