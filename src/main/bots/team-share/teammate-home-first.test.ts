import { afterEach, expect, it } from 'vitest'
import { hostSnapshotAffirmsWorktreeContents } from '../../../shared/remote-runtime/session-graph/host-session-snapshot-authority'
import { TEAMMATE_HOMES_SESSION_PARTITION } from '../../../shared/workspace-session/teammate-homes-session-partition'
import { physicalReload } from '../../runtime/agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { C, rig, settleTeammateRig } from './teammate-tabs.test-support'

afterEach(settleTeammateRig)

it('discards legacy grants and never opens a former teammate’s Home, including after restart', async () => {
  const r = await rig({ firstOpen: true })
  const fresh = await rig({ opened: await physicalReload(r) })
  expect(fresh.profile.getBots()[0]).not.toHaveProperty('shares')
  const owner = await fresh.ownerView()
  const [desk, phone] = await Promise.all([fresh.list('mate-desk'), fresh.list('mate-phone')])
  expect(desk.tabs).toEqual([])
  expect(phone.tabs).toEqual([])
  expect(fresh.homeOf()).toBeNull()
  expect(fresh.mineSaved()).toEqual([])
  expect(fresh.runtime['ptysById'].size).toBe(0)
  expect(await fresh.ownerView()).toBe(owner)
})

it('keeps the list of a teammate who already had tabs as it was: nothing added, nothing selected', async () => {
  const r = await rig({ firstOpen: true })
  await r.reveal('mate-desk', C)
  const before = r.mine()

  await r.list('mate-desk')

  expect(r.mine()).toEqual(before)
  expect(r.homeOf()).toBeNull()
})

it('loads an older saved empty teammate list as authoritative empty without opening Home', async () => {
  const r = await rig({ firstOpen: true })
  const ownerBefore = await r.ownerView()
  const saved = r.profile.getWorkspaceSession(TEAMMATE_HOMES_SESSION_PARTITION)
  r.profile.setWorkspaceSession(
    {
      ...saved,
      unifiedTabs: { ...saved?.unifiedTabs, [r.listOf()]: [] }
    },
    TEAMMATE_HOMES_SESSION_PARTITION
  )

  const frame = await r.list('mate-desk')
  expect(frame.tabs).toEqual([])
  expect(hostSnapshotAffirmsWorktreeContents(frame)).toBe(true)
  expect(r.homeOf()).toBeNull()
  expect(await r.ownerView()).toBe(ownerBefore)
})
