import { describe, expect, it, vi } from 'vitest'
import { GOOGLE_CREDENTIALS_PAGE } from '../../shared/google/google-client-config'
import { googleSignInScopes } from '../../shared/google/google-scopes'
import { HostCopyError } from '../../shared/host-copy/host-copy-error'

vi.mock('./google-credential-store', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  saveImportedGoogleClient: vi.fn()
}))

import { parseGoogleClientFile } from './google-client-file'
import { GoogleConnect } from './google-connect'
import { checkGoogleServices } from './google-readiness'

const installed = (fields: Record<string, unknown>) =>
  JSON.stringify({ installed: { client_id: '123-abc.apps.googleusercontent.com', ...fields } })

const REFUSALS: [string, string][] = [
  ['x'.repeat(70_000), 'googleClientFileTooLarge'],
  ['{', 'googleClientFileNotJson'],
  ['[]', 'googleClientFileNotClient'],
  ['{"type":"service_account"}', 'googleClientFileServiceAccount'],
  ['{"refresh_token":"private-refresh-token"}', 'googleClientFileSavedSignIn'],
  ['{"web":{}}', 'googleClientFileWebClient'],
  ['{}', 'googleClientFileNotOAuth'],
  [installed({}), 'googleClientFileNoSecret'],
  [installed({ client_secret: 12345 }), 'googleClientFileDamaged']
]

describe('Google client file refusals', () => {
  it.each(REFUSALS)(
    'classifies invalid credentials without exposing their contents (%#)',
    (text, code) => {
      const refusal = parseGoogleClientFile(text)
      expect(refusal).toMatchObject({
        ok: false,
        messageCode: code,
        messageParams: { steps: expect.stringContaining(GOOGLE_CREDENTIALS_PAGE) }
      })
      expect(JSON.stringify(refusal)).not.toContain('private-refresh-token')
    }
  )

  it('propagates the credential refusal code and setup link through google.client.import', async () => {
    const failure = await new GoogleConnect({ client: () => null })
      .importClient('{"web":{}}')
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(HostCopyError)
    expect(failure).toMatchObject({
      data: {
        hostCopy: {
          code: 'googleClientFileWebClient',
          params: { steps: expect.stringContaining(GOOGLE_CREDENTIALS_PAGE) }
        }
      }
    })
  })
})

describe('Google readiness that could not reach Google', () => {
  it('keeps its English detail and adds detailCode', async () => {
    const services = await checkGoogleServices({
      http: () => Promise.reject(new TypeError('fetch failed')),
      accessToken: 'access',
      grantedScopes: googleSignInScopes(['gmail']),
      choices: ['gmail']
    })
    expect(services[0]).toEqual({
      service: 'gmail',
      state: 'error',
      detail: "Couldn't reach Google.",
      detailCode: 'googleReadinessUnreachable'
    })
  })
})
