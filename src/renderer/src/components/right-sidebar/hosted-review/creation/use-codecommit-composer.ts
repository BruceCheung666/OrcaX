import { useCallback, useEffect } from 'react'
import {
  getWorktreeExecutionHostId,
  toRuntimeExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getWorktreeOperationStore } from '../../source-control/panel/worktree-operation-store'
import type {
  PullRequestDraftFields,
  UseCreatePullRequestDialogFieldsOptions
} from './create-pull-request-dialog-field-model'

export function useCodeCommitComposer({
  eligibility,
  repo,
  workspace,
  worktreeId,
  branch,
  target
}: Pick<
  UseCreatePullRequestDialogFieldsOptions,
  'eligibility' | 'repo' | 'workspace' | 'worktreeId' | 'branch' | 'target'
>) {
  const store =
    eligibility?.provider === 'codecommit' && worktreeId && repo
      ? getWorktreeOperationStore(
          worktreeId,
          getWorktreeExecutionHostId(
            workspace ?? {},
            repo,
            target?.kind === 'environment'
              ? toRuntimeExecutionHostId(target.environmentId)
              : undefined
          ),
          workspace?.instanceId
        )
      : null
  const key = eligibility?.codeCommitTarget?.key
  useEffect(() => {
    if (!store || !key) {
      return
    }
    const previous = store.getState()
    if (previous.codeCommitTargetKey === key) {
      return
    }
    const staleError =
      previous.codeCommitTargetKey &&
      previous.createPrIntentNotice?.tone === 'destructive' &&
      !previous.createPrIntentRun &&
      !previous.isCreatingPr
    store.setState({ codeCommitTargetKey: key, ...(staleError && { createPrIntentNotice: null }) })
  }, [key, store])

  // Settings navigation unmounts the composer. Keep only edited fields on this copy.
  const remember = useCallback(
    (edits: Partial<Pick<PullRequestDraftFields, 'base' | 'title' | 'body'>>) => {
      if (!store || !branch) {
        return
      }
      const saved = store.getState().codeCommitDraft
      store.setState({
        codeCommitDraft: { ...(saved?.branch === branch ? saved : { branch }), ...edits }
      })
    },
    [branch, store]
  )

  return { store, remember }
}
