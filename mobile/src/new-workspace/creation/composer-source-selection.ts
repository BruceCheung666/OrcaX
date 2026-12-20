import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { MobileComposerCreateSelection } from '../source-selection/mobile-composer-source-types'

import {
  resolveComposerMrBase,
  resolveComposerPrBase
} from '../source-selection/composer-source-base-resolve'
import { getBaseResolveError } from '../source-selection/composer-source-copy'
import type { SetupHooksCreateSource } from '../../../../src/shared/worktree/setup-hooks-create-source'
/** Reuse select-time PR/MR base resolution; resolve again only when a linked item lacks it. */
export async function resolveComposerSelectionBase<Selection extends MobileComposerCreateSelection>(
  client: RpcClient,
  selection: Selection,
  targetRepoId: string
): Promise<Selection> {
  if (selection.kind !== 'work-item' || selection.baseBranch) {
    return selection
  }
  const item = selection.item
  if (item.provider === 'linear' || (item.type !== 'pr' && item.type !== 'mr')) {
    return selection
  }
  const repoId = item.repoId ?? targetRepoId
  const resolved = await (
    item.type === 'pr'
      ? resolveComposerPrBase({ client, repoId, prNumber: item.number })
      : resolveComposerMrBase({ client, repoId, mrIid: item.number })
  ).catch((error: unknown) => {
    // Why: like Tasks, a failed PR/MR lookup blocks the create instead of using the default branch.
    // Rewrap so the submit's isRpcDeliveryUnknown check does not read a lookup timeout as a possible create.
    throw new Error(getBaseResolveError(error))
  })
  return {
    ...selection,
    baseBranch: resolved.baseBranch,
    compareBaseRef: resolved.compareBaseRef,
    pushTarget: resolved.pushTarget,
    branchNameOverride: resolved.branchNameOverride ?? selection.branchNameOverride
  }
}

/** The repo the create lands in: a GitHub or GitLab item keeps its own repo when another is selected. */
export function composerCreateRepoId(
  selection: MobileComposerCreateSelection | null | undefined,
  selectedRepoId: string
): string {
  return selection?.kind === 'work-item' &&
    (selection.item.provider === 'github' || selection.item.provider === 'gitlab')
    ? (selection.item.repoId ?? selectedRepoId)
    : selectedRepoId
}

/** The ref the create checks out, so its setup prompt shows that ref's orca.yaml. */
export function composerSetupHooksCreateSource(
  selection: MobileComposerCreateSelection
): SetupHooksCreateSource {
  switch (selection.kind) {
    case 'branch':
      return selection.reuse
        ? { kind: 'branch', ref: selection.localBranchName, baseBranch: selection.refName }
        : { kind: 'base', baseBranch: selection.baseBranch }
    case 'work-item':
      return { kind: 'base', baseBranch: selection.baseBranch }
    case 'new-branch':
      return { kind: 'base' }
  }
}
