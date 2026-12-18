import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { requestTaskFolderReview } from '@/store/slices/hosted-review/task-folder-review'
import type { TaskFolderSourceControlRoute } from '@/runtime/source-control/git/runtime-task-folder-client'
import { mapWithConcurrency } from '../../../../../../shared/concurrency/map-with-concurrency'
import type { HostedReviewForBranchOutcome } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { MultiRepoWorkspaceStatusSnapshot } from '../../../../../../shared/project/source-control/multi-repo-source-control-types'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { memberReviewKey } from '../../../../../../shared/workspace/workspace-git-review'
import { workspaceGitMemberId } from '../../../../../../shared/workspace/workspace-git-member'
import { useTaskFolderStatus } from '../../source-control/panel/use-task-folder-status'

export type ChecksWorkspace = Worktree &
  Required<Pick<Worktree, 'taskFolderRoot' | 'taskFolderMembers'>>

export function hasWorkspaceChecks(workspace: Worktree | null): workspace is ChecksWorkspace {
  return (
    !!workspace?.taskFolderRoot &&
    !!workspace.taskFolderMembers?.some(
      (member) =>
        member.kind === 'git' &&
        member.mode !== 'shared' &&
        (!!workspace.workspaceId || member.checkoutPath !== workspace.path)
    )
  )
}

function memberTargets(
  workspace: ChecksWorkspace,
  snapshot: MultiRepoWorkspaceStatusSnapshot | null
) {
  const byPath = new Map(snapshot?.repositories.map((repo) => [repo.rootPath, repo]))
  return workspace.taskFolderMembers
    .filter((member) => member.kind === 'git' && member.mode !== 'shared')
    .map((member) => {
      const id = workspaceGitMemberId(workspace, member)
      const status = byPath.get(member.checkoutPath)
      const missing =
        !status || (status.memberId !== undefined && status.memberId !== member.memberId)
      const unavailable = missing || !!status.error
      const branch = unavailable || status.branch === 'HEAD' ? null : status.branch
      const head = status?.head
      const key = JSON.stringify([
        id,
        member.sourcePath,
        branch,
        head,
        workspace.workspaceGitReviews?.[memberReviewKey(member)]?.revision
      ])
      return { id, key, member, branch, head, unavailable }
    })
}

type MemberRead = {
  data?: HostedReviewForBranchOutcome
  failed?: boolean
  details: boolean
  pending: boolean
  readAt: number
}
export type WorkspaceCheckRow = ReturnType<typeof memberTargets>[number] & { read?: MemberRead }

export function useWorkspaceChecks(
  workspace: ChecksWorkspace,
  route: TaskFolderSourceControlRoute,
  visible: boolean,
  selectedId: string | null
) {
  const { snapshot, failure, refreshing, loadStatus } = useTaskFolderStatus(
    route,
    workspace.taskFolderRoot,
    workspace.taskFolderMembers,
    visible
  )
  const targets = useMemo(() => memberTargets(workspace, snapshot), [workspace, snapshot])
  const selected = targets.find((target) => target.id === selectedId)
  const showAnchor =
    !workspace.workspaceId &&
    workspace.path !== workspace.taskFolderRoot &&
    selected?.member.checkoutPath === workspace.path
  const [reads, setReads] = useState(new Map<string, MemberRead>())
  const [manual, setManual] = useState(0)
  const [completedScan, setCompletedScan] = useState(0)
  const refresh = () => {
    setManual((value) => value + 1)
    loadStatus()
  }

  const run = useEffectEvent((signal: AbortSignal) => {
    const userRefresh = manual !== completedScan
    if (userRefresh) {
      setCompletedScan(manual)
    }
    const current = new Map<string, MemberRead>()
    const jobs: (WorkspaceCheckRow & { branch: string; state: MemberRead })[] = []
    for (const row of targets) {
      if (!row.branch) {
        continue
      }
      const previous = reads.get(row.key)
      const details = selected?.id === row.id
      const stale = !previous || previous.pending || Date.now() - previous.readAt >= 55_000
      if ((selected && !details) || (!userRefresh && !stale && (!details || previous.details))) {
        if (previous && !previous.pending) {
          current.set(row.key, previous)
        }
        continue
      }
      const state = { data: previous?.data, readAt: Date.now(), details, pending: true }
      current.set(row.key, state)
      jobs.push({ ...row, branch: row.branch, state })
    }
    setReads(current)
    void mapWithConcurrency(jobs, 4, async ({ member, branch, head, key, state }) => {
      if (signal.aborted) {
        return
      }
      const result = await requestTaskFolderReview(route, member.sourcePath, branch, {
        taskFolderMemberId: member.memberId,
        currentHeadOid: head,
        includeTaskFolderChecks: state.details,
        admissionTier: 'status',
        force: userRefresh,
        userRefresh
      }).then(
        (data) => ({ data }),
        () => ({ data: undefined, failed: true })
      )
      if (!signal.aborted) {
        setReads((previous) => new Map(previous).set(key, { ...state, ...result, pending: false }))
      }
    })
  })

  // File saves rescan Git status, but only a changed branch/head or a timed refresh needs a forge read.
  const signature = JSON.stringify(targets.map((target) => target.key))
  const period = snapshot && Math.floor(snapshot.scannedAt / 60_000)
  const waitingForScan = manual !== completedScan && refreshing
  useEffect(() => {
    if (!visible || showAnchor || period === null || failure || waitingForScan) {
      return
    }
    const controller = new AbortController()
    run(controller.signal)
    return () => controller.abort()
  }, [visible, showAnchor, period, failure, signature, selected?.id, manual, waitingForScan])

  const rows: WorkspaceCheckRow[] = targets.map((row) => ({ ...row, read: reads.get(row.key) }))
  return {
    rows,
    selected: rows.find((row) => row.id === selectedId),
    showAnchor,
    loading: !snapshot && !failure,
    failure,
    refresh,
    refreshing:
      refreshing ||
      (!failure &&
        (manual !== completedScan ||
          rows.some(
            (row) =>
              row.branch &&
              (!selected || selected.id === row.id) &&
              (!row.read || row.read.pending || (selected && !row.read.details))
          )))
  }
}
