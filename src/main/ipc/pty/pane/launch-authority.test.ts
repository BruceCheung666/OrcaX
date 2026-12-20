import { expect, it } from 'vitest'
import type { TerminalLaunchResult } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import {
  applyReattachedLaunchIdentity,
  assertPaneLaunchDestination,
  paneLaunchRequestWithProvider
} from './launch-authority'

it('pins a pane request before host planning and rejects conflicting nested selections', () => {
  const outer = { launchAgent: 'codex-third-party', codexProviderId: 'blue' }
  const request = { launch: { agent: 'codex-third-party' } }
  const planned = paneLaunchRequestWithProvider(request, outer)
  expect(planned).toEqual({ launch: { agent: 'codex-third-party', codexProviderId: 'blue' } })
  const conflict = paneLaunchRequestWithProvider(
    { launch: { ...request.launch, codexProviderId: 'green' } },
    outer
  )
  expect(() => assertPaneLaunchDestination({ ...outer, agentLaunch: conflict }, outer)).toThrow()
})

it('keeps the actual PTY destination on untyped reattach and rejects conflicting replay evidence', () => {
  const requested = { launchAgent: 'codex-third-party', codexProviderId: 'blue' } as const
  const live: TerminalLaunchResult = { ...requested, launchToken: 'live' }
  const other = { ...requested, codexProviderId: 'green' }
  const original = { ...live }
  expect(() => applyReattachedLaunchIdentity(other, live)).toThrow()
  expect(() => applyReattachedLaunchIdentity({ launchAgent: 'codex' }, live)).toThrow()
  expect(() => applyReattachedLaunchIdentity(requested, { launchAgent: 'codex' })).toThrow()
  expect(() => applyReattachedLaunchIdentity(requested, live, other)).toThrow()
  expect(() =>
    applyReattachedLaunchIdentity(requested, live, {
      ...requested,
      launchConfig: { codexProviderId: 'green', agentArgs: '', agentEnv: {} }
    })
  ).toThrow()
  expect(() =>
    applyReattachedLaunchIdentity(
      { agentLaunch: { launch: { agent: 'codex-third-party', codexProviderId: 'green' } } },
      live
    )
  ).toThrow()
  expect(live).toEqual(original)
  const attached: TerminalLaunchResult = {}
  applyReattachedLaunchIdentity({}, attached, live)
  expect(attached).toEqual({
    launchAgent: 'codex-third-party',
    codexProviderId: 'blue',
    launchToken: 'live'
  })
})
