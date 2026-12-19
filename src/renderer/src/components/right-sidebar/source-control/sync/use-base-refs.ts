import type { HostedReviewInfo } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { SourceControlWorktreeContext } from '../listing/use-worktree-context'
import {
  resolveSourceControlBaseRef,
  resolveSourceControlCompareBaseRef,
  resolveSourceControlPickerBaseRef
} from '../../../../../../shared/source-control/decisions/source-control-base-ref-resolution'
import { useSourceControlBaseRefDefault } from './use-base-ref-default'
import { useSourceControlScopeOwner } from '../panel/worktree-scope'

export function useSourceControlBaseRefs({
  activeRepoConnectionId,
  activeRepoExecutionHostId,
  activeRepoId,
  activeRepoWorktreeBaseRef,
  activeWorktreeBaseRef,
  hostedReview,
  isBranchVisible,
  isFolder,
  remoteStatus,
  settings
}: {
  activeRepoConnectionId: SourceControlWorktreeContext['activeRepoConnectionId']
  activeRepoExecutionHostId: SourceControlWorktreeContext['activeRepoExecutionHostId']
  activeRepoId: string | null
  activeRepoWorktreeBaseRef: string | undefined
  activeWorktreeBaseRef: string | undefined
  hostedReview: HostedReviewInfo | null
  isBranchVisible: boolean
  isFolder: boolean
  remoteStatus: SourceControlWorktreeContext['remoteStatus']
  settings: SourceControlWorktreeContext['settings']
}) {
  const recoverMemberBase = useSourceControlScopeOwner()?.recoverMemberBase
  const defaults = useSourceControlBaseRefDefault({
    activeRepoConnectionId,
    activeRepoExecutionHostId,
    activeRepoId,
    isBranchVisible,
    isFolder
  })

  const defaultBaseRef = defaults?.defaultBaseRef ?? null
  const pendingMemberBase = recoverMemberBase && !defaults
  const creationBase = recoverMemberBase ? defaults?.memberCreationBaseRef : undefined
  const normalizedWorktreeBaseRef = creationBase || activeWorktreeBaseRef?.trim() || null
  const normalizedRepoBaseRef = activeRepoWorktreeBaseRef?.trim() || null
  const baseRefOwnedByWorktree = normalizedWorktreeBaseRef !== null
  const pinnedBaseRef = normalizedWorktreeBaseRef ?? normalizedRepoBaseRef

  const effectiveBaseRef = pendingMemberBase
    ? null
    : resolveSourceControlBaseRef({
        worktreeBaseRef: normalizedWorktreeBaseRef,
        reviewBaseRefName: hostedReview?.baseRefName,
        repoBaseRef: normalizedRepoBaseRef,
        defaultBaseRef
      })
  // Keep comparison separate from the effectiveBaseRef used for PR/rebase targets.
  const compareBaseRef = pendingMemberBase
    ? null
    : resolveSourceControlCompareBaseRef({
        enabled: settings?.sourceControlCompareAgainstUpstream ?? false,
        worktreeBaseRef: normalizedWorktreeBaseRef,
        repoBaseRef: normalizedRepoBaseRef,
        upstreamName: remoteStatus?.upstreamName ?? null,
        fallbackBaseRef: effectiveBaseRef
      })
  const pickerBaseRef = resolveSourceControlPickerBaseRef({
    pinnedBaseRef,
    effectiveBaseRef
  })

  return {
    baseRefOwnedByWorktree,
    compareBaseRef,
    defaultBaseRef,
    effectiveBaseRef,
    normalizedRepoBaseRef,
    normalizedWorktreeBaseRef,
    pickerBaseRef,
    pinnedBaseRef
  }
}

export type SourceControlBaseRefs = ReturnType<typeof useSourceControlBaseRefs>
