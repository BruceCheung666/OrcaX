import { expect, it } from 'vitest'
import { buildMobileAiVaultResumeLaunch } from './ai-vault-resume-launch'

it('rebuilds a recorded provider resume on its host and refuses a different account home', () => {
  const session = {
    agent: 'codex-third-party' as const,
    sessionId: '76543210-1234-4234-8234-123456789abc',
    cwd: '/work/folder with spaces',
    executionHostId: 'runtime:west-host' as const,
    executionHostPlatform: 'linux' as const,
    codexHome: null,
    codexProviderId: 'west',
    accountHome: { kind: 'codex-third-party' as const, codexProviderId: 'west' },
    resumeCommand: 'codex resume untrusted'
  }
  const launch = buildMobileAiVaultResumeLaunch({ session, workspacePlatform: 'linux' })
  expect(launch).toMatchObject({
    launchAgent: 'codex-third-party',
    codexProviderId: 'west',
    launchConfig: { codexProviderId: 'west' },
    cwd: '/work/folder with spaces',
    resumeProviderSession: { key: 'session_id', id: '76543210-1234-4234-8234-123456789abc' }
  })
  expect(launch.command).not.toContain('untrusted')
  expect(launch.command).not.toContain('/work/')
  expect(() =>
    buildMobileAiVaultResumeLaunch({
      session: { ...session, accountHome: { kind: 'codex-third-party', codexProviderId: 'east' } },
      workspacePlatform: 'linux'
    })
  ).toThrow()
})
