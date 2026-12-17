import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  wslMoveSchema,
  wslMoveUndoSchema
} from '../../shared/telemetry/schemas/telemetry-wsl-move-event-schemas'
import type { WslMoveDriverDeps } from '../persistence/moving-wsl-projects/execution/wsl-move-driver-ports'
import { track } from './client'
import { runTrackedWslMove } from './wsl-move-telemetry'

vi.mock('./client', () => ({ track: vi.fn(() => true), isTelemetryEnabled: () => true }))

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = Date.parse('2026-12-07T12:00:00.000Z')
const ago = (ms: number): string => new Date(NOW - ms).toISOString()

function rows(event: string): unknown[] {
  return vi
    .mocked(track)
    .mock.calls.filter(([name]) => name === event)
    .map(([, props]) => props)
}

afterEach(() => {
  vi.mocked(track).mockClear()
})

describe('wsl_move initiator', () => {
  it('tags every row, progress event and the driver deps, so the journal keeps it for the undo', async () => {
    const progress = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the tracker reads only now and progress.
    const deps = { now: () => new Date(NOW), progress } as unknown as WslMoveDriverDeps
    const seen: (string | undefined)[] = []
    await runTrackedWslMove(deps, 'auto', async (tracked) => {
      seen.push(tracked.initiator)
      tracked.progress({ distro: 'Ubuntu', step: 'preparing' })
      return { outcome: 'moved', migrationId: 'm1', phase: 'retained', reloadRequired: true }
    })
    expect(seen).toEqual(['auto'])
    // The window keeps Orca's own move out of the move dialog by this tag.
    expect(progress).toHaveBeenCalledWith({
      distro: 'Ubuntu',
      step: 'preparing',
      initiator: 'auto'
    })
    const sent = rows('wsl_move')
    expect(sent).toEqual([
      expect.objectContaining({ outcome: 'started', initiator: 'auto' }),
      expect.objectContaining({ outcome: 'finished', initiator: 'auto' })
    ])
    for (const row of sent) {
      expect(wslMoveSchema.parse(row)).toEqual(row)
    }
  })
})

describe('wsl_move_undo schema', () => {
  // Retired, but older builds' rows must still validate.
  it('still accepts an older build row', () => {
    const row = {
      outcome: 'released',
      duration_bucket: 'lt_5s',
      initiator: 'auto',
      since_move_bucket: '1d_7d',
      undo_kind: 'use_here'
    }
    expect(wslMoveUndoSchema.safeParse(row).success).toBe(true)
    expect(wslMoveUndoSchema.safeParse({ ...row, since_move_bucket: ago(DAY) }).success).toBe(false)
  })
})
