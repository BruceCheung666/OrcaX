import type { TaskRepo } from '../../../../src/shared/work-items/task-repo-selection'
export {
  resolveComposerSelectionBase,
  composerCreateRepoId,
  composerSetupHooksCreateSource
} from './composer-source-selection'
import type { TuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent'
import type { AgentLaunchPrompt } from '../../../../src/shared/agent-launch/contracts/agent-launch-intent'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { MobileComposerCreateSelection } from '../source-selection/mobile-composer-source-types'
import { resolveWorkspaceCreateName } from '../../../../src/shared/workspace/naming/workspace-name'
import type { WorkspaceAgentChoice } from './workspace-agent-selection'
import { toTaskItem } from '../source-selection/composer-work-item-task'
import {
  type RepoChoices,
  startupAgentCreateFields,
  buildTaskWorkspaceCreateParams,
  type WorkspaceCreateParams
} from './workspace-create-params'
import type { SetupDecision as WorkspaceCreateSetupDecision } from '../../../../src/shared/worktree/create-types'
import {
  createWorktreeWithNameRetry,
  type WorktreeCreateParent,
  type WorktreeCreateResult
} from './worktree-create-retry'
import type { WorktreeCreateAgentLaunch } from '../../session/agent-launch/agent-launch-request'
import { seedMobileCreatedChatDraft } from '../../session/native-chat/composer/drafts/mobile-created-chat-draft'
import type { WorktreeCreateIdempotencyProbe } from './worktree-create-idempotency-policy'
import { getClientWorktreeCreateCandidate } from '../../../../src/shared/new-workspace/worktree-create-retry-policy'

// Host resolution applies agent permission flags and shell quoting.
export type WorkspaceCreateAgentBundle = {
  choice: WorkspaceAgentChoice
  codexProviderId?: string
}

export type CreateWorkspaceFromComposerArgs = {
  client: RpcClient
  hostId?: string
  executionHost?: string
  selection: MobileComposerCreateSelection
  targetRepo: TaskRepo
  setupDecision: WorkspaceCreateSetupDecision
  approvedSetupHash?: string
  agent: WorkspaceCreateAgentBundle
  workspaceName: string | undefined
  nameIsAutoManaged?: boolean
  note: string | undefined
  worktreeCreateIdempotency: WorktreeCreateIdempotencyProbe
  agentLaunchSupported: WorktreeCreateAgentLaunch['supported']
  branchIntentSupported?: boolean | Promise<boolean>
  repoChoices?: RepoChoices
  parent?: WorktreeCreateParent
}

export async function createWorkspaceFromComposerSource(
  args: CreateWorkspaceFromComposerArgs
): Promise<WorktreeCreateResult> {
  if (args.selection.kind === 'branch') {
    return createBranchWorkspace({ ...args, selection: args.selection })
  }
  if (args.selection.kind === 'new-branch') {
    return createNewBranchWorkspace({ ...args, selection: args.selection })
  }
  return createWorkItemWorkspace({ ...args, selection: args.selection })
}

function resolveComposerAgentLaunch(
  agentId: TuiAgent | undefined,
  supported: WorktreeCreateAgentLaunch['supported'],
  codexProviderId?: string,
  prompt?: AgentLaunchPrompt
): WorktreeCreateAgentLaunch | undefined {
  return agentId
    ? { agent: agentId, codexProviderId, supported, ...(prompt ? { prompt } : {}) }
    : undefined
}

async function createWorkItemWorkspace(
  args: CreateWorkspaceFromComposerArgs & {
    selection: Extract<MobileComposerCreateSelection, { kind: 'work-item' }>
  }
): Promise<WorktreeCreateResult> {
  // The caller resolved the start point before showing its setup; creating from another could run unseen setup.
  const { client, selection, targetRepo, setupDecision, agent, workspaceName, note } = args
  const taskItem = toTaskItem(selection.item, targetRepo.id)
  const { baseBranch, compareBaseRef, pushTarget, branchNameOverride } = selection
  const createdWithAgentId = agent.choice === 'blank' ? undefined : agent.choice
  const draftUrl = taskItem.source.url?.trim() ?? ''
  const agentLaunch = resolveComposerAgentLaunch(
    createdWithAgentId,
    args.agentLaunchSupported,
    agent.codexProviderId,
    draftUrl ? { text: draftUrl, delivery: 'draft' } : undefined
  )
  const params = buildTaskWorkspaceCreateParams({
    item: taskItem,
    targetRepo,
    setupDecision,
    agent: agent.choice,
    codexProviderId: agent.codexProviderId,
    workspaceName,
    note,
    baseBranch,
    compareBaseRef,
    branchNameOverride,
    pushTarget,
    nameIsAutoManaged: args.nameIsAutoManaged
  })
  // Reuse the computed name for collision suffixes, matching blank-workspace creation.
  const result = await createWorktreeWithNameRetry({
    repoChoices: args.repoChoices,
    parent: args.parent,
    approvedSetupHash: args.approvedSetupHash,
    client,
    baseName: String(params.name),
    worktreeCreateIdempotency: args.worktreeCreateIdempotency,
    ...(params.branchNameOverride ? { maxAttempts: 1 } : {}),
    ...(agentLaunch ? { agentLaunch } : {}),
    buildParams: (name) => ({ ...params, name })
  })
  if (!('error' in result) && result.structuredTabId && draftUrl) {
    await seedMobileCreatedChatDraft(
      args.hostId,
      result.worktreeId,
      result.structuredTabId,
      draftUrl,
      args.executionHost
    )
  }
  return result
}

async function createBranchWorkspace(
  args: CreateWorkspaceFromComposerArgs & {
    selection: Extract<MobileComposerCreateSelection, { kind: 'branch' }>
  }
): Promise<WorktreeCreateResult> {
  const {
    client,
    selection,
    targetRepo: { id: targetRepoId },
    setupDecision,
    agent,
    workspaceName,
    nameIsAutoManaged,
    note
  } = args
  const createdWithAgentId = agent.choice === 'blank' ? undefined : agent.choice
  const agentLaunch = resolveComposerAgentLaunch(
    createdWithAgentId,
    args.agentLaunchSupported,
    agent.codexProviderId
  )
  const manualDisplayName = nameIsAutoManaged === true ? undefined : workspaceName?.trim()
  const applyCommon = (params: WorkspaceCreateParams): WorkspaceCreateParams => {
    Object.assign(params, startupAgentCreateFields(createdWithAgentId, agent.codexProviderId))
    if (note?.trim()) {
      params.comment = note.trim()
    }
    return params
  }

  if (selection.reuse) {
    // A reused branch is fixed; display-name suffixes cannot resolve its collision, so fail before wasting retries.
    const baseName = resolveWorkspaceCreateName({
      draft: workspaceName,
      fallback: selection.localBranchName
    })
    return createWorktreeWithNameRetry({
      repoChoices: args.repoChoices,
      parent: args.parent,
      approvedSetupHash: args.approvedSetupHash,
      client,
      baseName,
      worktreeCreateIdempotency: args.worktreeCreateIdempotency,
      ...(agentLaunch ? { agentLaunch } : {}),
      maxAttempts: 1,
      branchIntentSupported: args.branchIntentSupported,
      buildParams: (name) =>
        applyCommon({
          repo: `id:${targetRepoId}`,
          name,
          ...(manualDisplayName
            ? { displayName: manualDisplayName, displayNameKind: 'user' as const }
            : {}),
          setupDecision,
          baseBranch: selection.refName,
          branchNameOverride: selection.localBranchName,
          branchIntent: 'open-existing-v2'
        })
    })
  }

  const baseName = resolveWorkspaceCreateName({
    draft: workspaceName,
    fallback: selection.branchNameOverride || selection.localBranchName
  })
  return createWorktreeWithNameRetry({
    repoChoices: args.repoChoices,
    parent: args.parent,
    approvedSetupHash: args.approvedSetupHash,
    client,
    baseName,
    worktreeCreateIdempotency: args.worktreeCreateIdempotency,
    branchIntentSupported: args.branchIntentSupported,
    ...(agentLaunch ? { agentLaunch } : {}),
    buildParams: (candidate, attempt) => {
      const params: WorkspaceCreateParams = {
        repo: `id:${targetRepoId}`,
        name: candidate,
        setupDecision,
        branchIntent: 'create-new',
        baseBranch: selection.baseBranch,
        ...(manualDisplayName
          ? { displayName: manualDisplayName, displayNameKind: 'user' as const }
          : {})
      }
      if (selection.branchNameOverride) {
        params.branchNameOverride = getClientWorktreeCreateCandidate(
          selection.branchNameOverride,
          attempt
        )
      }
      return applyCommon(params)
    }
  })
}

async function createNewBranchWorkspace(
  args: CreateWorkspaceFromComposerArgs & {
    selection: Extract<MobileComposerCreateSelection, { kind: 'new-branch' }>
  }
): Promise<WorktreeCreateResult> {
  const {
    client,
    selection,
    targetRepo: { id: targetRepoId },
    setupDecision,
    agent,
    workspaceName,
    nameIsAutoManaged,
    note
  } = args
  const createdWithAgentId = agent.choice === 'blank' ? undefined : agent.choice
  const agentLaunch = resolveComposerAgentLaunch(
    createdWithAgentId,
    args.agentLaunchSupported,
    agent.codexProviderId
  )
  const manualDisplayName = nameIsAutoManaged === true ? undefined : workspaceName?.trim()
  // Preserve typed git branch names, including slashes; sanitize only the folder, and retry suffixes against the branch name.
  return createWorktreeWithNameRetry({
    repoChoices: args.repoChoices,
    parent: args.parent,
    approvedSetupHash: args.approvedSetupHash,
    client,
    baseName: selection.branchName,
    worktreeCreateIdempotency: args.worktreeCreateIdempotency,
    ...(agentLaunch ? { agentLaunch } : {}),
    buildParams: (candidate) => {
      const params: WorkspaceCreateParams = {
        repo: `id:${targetRepoId}`,
        name: candidate,
        setupDecision,
        branchNameOverride: candidate,
        ...(manualDisplayName
          ? { displayName: manualDisplayName, displayNameKind: 'user' as const }
          : {}),
        ...startupAgentCreateFields(createdWithAgentId, agent.codexProviderId)
      }
      if (note?.trim()) {
        params.comment = note.trim()
      }
      return params
    }
  })
}
