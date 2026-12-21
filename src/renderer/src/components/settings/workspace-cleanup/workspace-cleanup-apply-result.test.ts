// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getDefaultWorkspaceCleanupRules } from '../../../../../shared/workspace-cleanup/workspace-cleanup-policy'
import type { WorkspaceCleanupApplyResult } from '../../../../../shared/workspace-cleanup/workspace-cleanup-run'
import {
  applyWorkspaceCleanupRules,
  workspaceCleanupApplyResultCopy
} from './workspace-cleanup-apply-result'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: vi.fn() }))

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const toasts = () =>
  toast.getToasts().map((entry) => ({
    id: entry.id,
    title: 'title' in entry ? entry.title : undefined
  }))

const input = {
  rules: { ...getDefaultWorkspaceCleanupRules(), merged: { enabled: true } },
  expectedRules: getDefaultWorkspaceCleanupRules(),
  worktreeIds: ['test-worktree'],
  target: 'merged' as const,
  showEmpty: true
}
const none = { status: 'done', deleted: 0, freedBytes: 0, kept: 0 } as const

it('does not report a successful Apply that only disables rules', () => {
  expect(workspaceCleanupApplyResultCopy(none, false)).toBeNull()
})

it('replaces an unanswered loading toast with an unknown outcome at the local deadline', async () => {
  vi.useFakeTimers()
  vi.mocked(callRuntimeRpc).mockReturnValue(new Promise(() => {}))
  const loading = vi.spyOn(toast, 'loading')
  const settled = applyWorkspaceCleanupRules(input)
  const id = loading.mock.results[0].value
  await vi.advanceTimersByTimeAsync(10 * 60 * 1000)
  await settled
  expect(toasts().find((entry) => entry.id === id)?.title).toBe('Cleanup may still be running')
})

it('reports an unknown outcome when the local transport rejects', async () => {
  vi.mocked(callRuntimeRpc).mockRejectedValueOnce(new Error('connection lost'))
  const before = toasts().length
  await applyWorkspaceCleanupRules(input)
  expect(
    toasts()
      .slice(before)
      .map((entry) => entry.title)
  ).toEqual(['Cleanup may still be running'])
})

it('does not publish a cleanup result into a window that has closed', async () => {
  const reply = Promise.withResolvers<WorkspaceCleanupApplyResult>()
  vi.mocked(callRuntimeRpc).mockReturnValueOnce(reply.promise)
  const settled = applyWorkspaceCleanupRules(input)
  const latest = toasts().at(-1)
  expect(latest?.title).toBe('Deleting 1 workspace…')
  window.dispatchEvent(new Event('pagehide'))
  reply.resolve({ ...none, deleted: 1 })
  await settled
  expect(toasts().at(-1)?.title).toBe('Deleting 1 workspace…')
})
