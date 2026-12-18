import { expect, it } from 'vitest'
import { authenticateMobileE2EE } from './mobile-e2ee-auth-validation'
import type { DesktopMobileE2EEV2Session } from './mobile-e2ee-v2-desktop-session'

it('rejects a teammate view even on an authorized direct device', () => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: token auth reads only the transcript hash
  const v2Session = { transcriptHashB64: 'transcript' } as DesktopMobileE2EEV2Session
  const token = {
    type: 'e2ee_auth',
    v: 2,
    transcriptHashB64: 'transcript',
    deviceToken: 'token',
    clientCapabilities: ['rpc.binary-channels.v1']
  }
  const auth = (input: string) =>
    authenticateMobileE2EE({
      plaintext: input,
      v2Session,
      v2TokenCapabilities: true,
      resolveDevice: () => ({ deviceToken: 'token', scope: 'runtime' })
    })
  expect(auth(JSON.stringify(token))).toMatchObject({
    ok: true,
    clientCapabilities: ['rpc.binary-channels.v1']
  })
  expect(
    auth(
      JSON.stringify({
        ...token,
        teammateView: { accountId: 'acct-maya', botId: 'ivy' }
      })
    )
  ).toEqual({ ok: false, code: 'bad_auth' })
})

it('never signs a legacy auth naming a teammate view in as the plain device', () => {
  const auth = (extra: Record<string, unknown>) =>
    authenticateMobileE2EE({
      plaintext: JSON.stringify({ type: 'e2ee_auth', deviceToken: 'token', ...extra }),
      v2Session: null,
      resolveDevice: () => ({ deviceToken: 'token', scope: 'runtime' })
    })
  expect(auth({})).toMatchObject({ ok: true })
  expect(auth({ teammateView: { accountId: 'acct-maya', botId: 'ivy' } })).toEqual({
    ok: false,
    code: 'bad_auth'
  })
})
