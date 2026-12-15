import { useEffect, useMemo, useRef } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreEntry, useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { workspaceOwnerKeys } from '@/lib/workspace/ownership/worktree-runtime-owner-state'
import { findIndexedRepoOwnerForHost } from '@/lib/workspace/ownership/repo-owner-index'
import { workspaceGitMemberRow } from '@/lib/workspace/ownership/workspace-git-member-row'
import { useSourceControlWatchConsumer } from '@/components/editor/external-changes/watching/source-control-watch-consumers'
import type { Worktree } from '../../../../../../shared/worktree/types'
import type { WorkspaceMember } from '../../../../../../shared/workspace/workspace'
import {
  needsMemberCreationBaseLookup,
  workspaceGitMemberId
} from '../../../../../../shared/workspace/workspace-git-member'
import { memberReviewKey } from '../../../../../../shared/workspace/workspace-git-review'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { useWorktreeGitStatusObservation } from '../sync/use-worktree-git-status-observation'
import { sourceControlFileWatchRuntimeEnvironmentId } from '../sync/worktree-git-owner-target'
import {
  SourceControlScopeProvider,
  useSourceControlScope,
  useSourceControlSectionActive,
  type SourceControlScope
} from './worktree-scope'
import { GitSourceControlPanel } from './panel-ready'

export function WorkspaceGitMemberPanel({
  workspace,
  member,
  refreshTick
}: {
  workspace: Worktree
  member: WorkspaceMember
  refreshTick: number
}) {
  const t = useTranslate()
  const placementWorkspaceId = useSourceControlScope()?.placementWorkspaceId ?? workspace.id
  const executionHostId = workspace.hostId ?? LOCAL_EXECUTION_HOST_ID
  const worktreeId = workspaceGitMemberId(workspace, member)
  const recoverMemberBase =
    needsMemberCreationBaseLookup(member) &&
    workspace.workspaceGitReviews?.[memberReviewKey(member)]?.baseRef === undefined
  const worktree = useAppStoreFields(['worktreesByRepo', 'gitMemberViews'], (s) =>
    workspaceGitMemberRow(s, worktreeId, executionHostId)
  )
  const registered = useAppStoreKey('repos', (repos) =>
    member.repoId ? findIndexedRepoOwnerForHost(repos, member.repoId, executionHostId) : null
  )
  const owner = useMemo<SourceControlScope | null>(() => {
    if (!worktree || registered?.kind === 'folder') {
      return null
    }
    const repo = registered ?? {
      id: worktree.repoId,
      path: member.sourcePath,
      displayName: member.displayName,
      kind: 'git',
      executionHostId,
      badgeColor: '',
      addedAt: 0
    }
    return {
      worktreeId,
      worktree,
      repo,
      repoId: repo.id,
      placementWorkspaceId,
      recoverMemberBase,
      executionHostId,
      attachedAt: 0
    }
  }, [
    worktreeId,
    worktree,
    registered,
    member,
    placementWorkspaceId,
    recoverMemberBase,
    executionHostId
  ])

  if (!owner) {
    return (
      <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
        {t('sourceControl.multiRepo.unavailable', 'Unavailable')}
      </p>
    )
  }
  return <MemberBody key={worktreeId} owner={owner} refreshTick={refreshTick} />
}

function MemberBody({ owner, refreshTick }: { owner: SourceControlScope; refreshTick: number }) {
  const { worktreeId, worktree } = owner
  const active = useSourceControlSectionActive()
  const huge = useAppStoreEntry('gitStatusHugeByWorktree', worktreeId)
  const watchHost = useAppStoreFields([...workspaceOwnerKeys, 'gitMemberViews'], (state) =>
    sourceControlFileWatchRuntimeEnvironmentId(state, owner)
  )
  const refresh = useWorktreeGitStatusObservation(owner, { enabled: active })
  const lastRefresh = useRef(refreshTick)
  useEffect(() => {
    if (lastRefresh.current !== refreshTick) {
      lastRefresh.current = refreshTick
      refresh()
    }
  }, [refreshTick, refresh])
  useSourceControlWatchConsumer(
    worktreeId,
    active && !huge && watchHost !== undefined
      ? {
          worktreeId,
          worktreePath: worktree.path,
          connectionId: owner.repo.connectionId ?? undefined,
          runtimeEnvironmentId: watchHost
        }
      : null
  )
  return (
    <SourceControlScopeProvider owner={owner} active={active}>
      <GitSourceControlPanel />
    </SourceControlScopeProvider>
  )
}
