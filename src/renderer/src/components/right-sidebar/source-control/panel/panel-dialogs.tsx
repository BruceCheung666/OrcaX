import { toast } from 'sonner'
import { isWorkspaceGitMemberId } from '#shared/workspace/workspace-git-member'
import { readSourceControlLaunchRecipeAgentId } from '../../../../../../shared/source-control/ai/source-control-launch-agent-selection'
import { SourceControlDialogLayer } from './dialog-layer'
import type { SourceControlPanelReadyProps } from './panel-props'

/** Every modal the panel can raise, kept outside the scrolling surface so none of them clip. */
export function SourceControlPanelDialogs({
  activeRepo,
  activeWorktree,
  model
}: SourceControlPanelReadyProps) {
  const {
    activeConnectionId,
    activeGroupId,
    activeSourceControlLaunchPlatform,
    activeWorktreeId,
    baseRefDialogOpen,
    baseRefOwnedByWorktree,
    cancelPendingDiscard,
    canUsePrimaryBaseRef,
    commitGenerationDialogOpen,
    commitMessageGeneration,
    confirmPendingDiscard,
    getLaunchActionRecipe,
    handleConfirmDiffCommentsClear,
    handleGeneratePullRequestFields,
    handleSaveCommitMessageGenerationDefaults,
    handleSavePullRequestGenerationDefaults,
    isClearingDiffComments,
    normalizedWorktreeBaseRef,
    openSourceControlAiSettings,
    pendingDiffCommentsClearCount,
    pendingDiffCommentsClearDescription,
    pendingDiscard,
    pickedBaseRefSavesToWorktree,
    pickerBaseRef,
    pullRequestGenerationDialogOpen,
    refreshBranchCompare,
    resolveConflictsEditor,
    resolveConflictsComposerOpen,
    resolveConflictsPrompt,
    resolveConflictsRecoveryContext,
    resolvedPendingDiffCommentsClear,
    reviewSetsBaseRef,
    saveLaunchActionDefault,
    setBaseRefDialogOpen,
    setCommitGenerationDialogOpen,
    setPendingDiffCommentsClear,
    setPullRequestGenerationDialogOpen,
    setResolveConflictsComposerOpen,
    settings,
    sourceControlAiActionsVisible,
    sourceControlAiDiscoveryHostKey,
    updateRepo,
    updateWorktreeMeta
  } = model
  const { handleGenerate } = commitMessageGeneration

  const member = isWorkspaceGitMemberId(activeWorktree.id)
  async function changeBaseRef(baseRef?: string) {
    if (member || (baseRef === undefined ? baseRefOwnedByWorktree : pickedBaseRefSavesToWorktree)) {
      const result = await updateWorktreeMeta(activeWorktree.id, { baseRef })
      if (!result.ok) {
        toast.error(result.error)
        return
      }
    } else {
      await updateRepo(activeRepo.id, { worktreeBaseRef: baseRef })
    }
    setBaseRefDialogOpen(false)
    window.setTimeout(() => void refreshBranchCompare(), 0)
  }
  return (
    <SourceControlDialogLayer
      clearNotesOpen={resolvedPendingDiffCommentsClear !== null}
      clearNotesDescription={pendingDiffCommentsClearDescription}
      clearNotesCount={pendingDiffCommentsClearCount}
      isClearingNotes={isClearingDiffComments}
      onDismissClearNotes={() => setPendingDiffCommentsClear(null)}
      onConfirmClearNotes={() => void handleConfirmDiffCommentsClear()}
      pendingDiscard={pendingDiscard}
      onCancelDiscard={cancelPendingDiscard}
      onConfirmDiscard={confirmPendingDiscard}
      baseRefDialogOpen={baseRefDialogOpen}
      onBaseRefDialogOpenChange={setBaseRefDialogOpen}
      baseRefRepoId={member ? activeWorktree.id : activeRepo.id}
      baseRefHostId={model.scope?.executionHostId ?? undefined}
      pickerBaseRef={pickerBaseRef}
      pickerBaseRefFromReview={reviewSetsBaseRef}
      pickerBaseRefFromWorktree={normalizedWorktreeBaseRef !== null}
      onSelectBaseRef={(ref) => void changeBaseRef(ref)}
      onUsePrimaryBaseRef={canUsePrimaryBaseRef ? () => void changeBaseRef() : undefined}
      sourceControlAiActionsVisible={sourceControlAiActionsVisible}
      resolveConflictsEditor={resolveConflictsEditor}
      resolveConflictsComposerOpen={resolveConflictsComposerOpen}
      recoveryContext={resolveConflictsRecoveryContext}
      onResolveConflictsComposerOpenChange={setResolveConflictsComposerOpen}
      resolveConflictsPrompt={resolveConflictsPrompt}
      worktreeId={activeWorktreeId}
      groupId={activeGroupId ?? activeWorktreeId}
      connectionId={activeConnectionId}
      repoId={activeRepo.id}
      launchPlatform={activeSourceControlLaunchPlatform}
      savedResolveConflictsAgentId={readSourceControlLaunchRecipeAgentId(
        getLaunchActionRecipe('resolveConflicts')
      )}
      savedResolveConflictsCommandInputTemplate={
        getLaunchActionRecipe('resolveConflicts').commandInputTemplate ?? null
      }
      savedResolveConflictsAgentArgs={getLaunchActionRecipe('resolveConflicts').agentArgs ?? null}
      onSaveAgentDefault={saveLaunchActionDefault}
      onOpenSourceControlAiSettings={openSourceControlAiSettings}
      commitGenerationDialogOpen={commitGenerationDialogOpen}
      onCommitGenerationDialogOpenChange={setCommitGenerationDialogOpen}
      pullRequestGenerationDialogOpen={pullRequestGenerationDialogOpen}
      onPullRequestGenerationDialogOpenChange={setPullRequestGenerationDialogOpen}
      settings={settings}
      repo={activeRepo}
      discoveryHostKey={sourceControlAiDiscoveryHostKey}
      linkedIssue={activeWorktree.linkedIssue ?? null}
      onGenerateCommitMessage={(params) => {
        void handleGenerate({ sourceControlAiResolvedParams: params })
      }}
      onSaveCommitMessageDefaults={handleSaveCommitMessageGenerationDefaults}
      onGeneratePullRequestFields={(params) => {
        void handleGeneratePullRequestFields({ sourceControlAiResolvedParams: params })
      }}
      onSavePullRequestDefaults={handleSavePullRequestGenerationDefaults}
    />
  )
}
