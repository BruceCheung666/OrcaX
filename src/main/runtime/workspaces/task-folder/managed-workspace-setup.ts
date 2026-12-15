import path from 'node:path'
import type { WorkspaceMember } from '../../../../shared/workspace/workspace'
import type { WorkspaceHookOwner } from '../../../../shared/workspace-setup/hooks/workspace-hook-owner'
import type { ApprovedSetupHashes } from '../../../../shared/worktree/creation/approved-setup-hashes'
import type { SetupDecision, SetupTrustMismatch } from '../../../../shared/worktree/create-types'
import { resolveHookCommandSourcePolicy } from '../../../../shared/workspace-setup/hooks/hook-command-source-policy'
import { getSetupTrustContent } from '../../../../shared/workspace-setup/hooks/orca-hook-setup-config'
import {
  getEffectiveHooksFromConfig,
  getEffectiveSetupRunPolicy,
  shouldRunSetupForCreate
} from '../../../workspace-hooks/effective-hook-config'
import { hashOrcaHookTrustContent } from '../../../workspace-hooks/created-worktree-setup-trust'
import { loadHooksAsync } from '../../../workspace-hooks/hooks'
import {
  buildChainedTaskFolderSetupScript,
  type CompanionSetupStep
} from './companion-setup-script'
import {
  assertRealTaskFolderRoot,
  readPendingManifestState,
  verifyGitMemberCheckoutDir
} from './task-folder-symlink'

export type ManagedWorkspaceSetup = {
  workspaceId: string
  members: readonly WorkspaceMember[]
  getRegisteredMemberRepo: (id: string) => WorkspaceHookOwner | undefined
}

export async function resolveManagedWorkspaceSetup(
  rootPath: string,
  workspace: ManagedWorkspaceSetup,
  decision: SetupDecision,
  approved: ApprovedSetupHashes
): Promise<{ script?: string; mismatch?: SetupTrustMismatch }> {
  if (decision === 'skip') {
    return {}
  }
  const root = await assertRealTaskFolderRoot(rootPath)
  const state =
    root && (await readPendingManifestState(path.join(root.rootPath, '.orca-task-folder.json')))
  if (!root || state?.workspaceId !== workspace.workspaceId || state.cleanupPending) {
    throw new Error('The workspace directory changed before setup.')
  }
  const steps: CompanionSetupStep[] = []
  const hashes = new Set([approved.approvedSetupHash, ...(approved.approvedSetupHashes ?? [])])
  let needsApproval = false
  for (const member of workspace.members) {
    if (member.kind !== 'git' || member.mode === 'existing') {
      continue
    }
    const registered = member.repoId && workspace.getRegisteredMemberRepo(member.repoId)
    const owner: WorkspaceHookOwner =
      registered && registered.path === member.sourcePath
        ? registered
        : { id: member.memberId, path: member.sourcePath, displayName: member.displayName }
    if (decision === 'inherit' && getEffectiveSetupRunPolicy(owner) === 'ask') {
      continue
    }
    if (!shouldRunSetupForCreate(owner, decision)) {
      continue
    }
    if (!(await verifyGitMemberCheckoutDir(root, member.checkoutPath, member.displayName))) {
      throw new Error(`Missing workspace checkout: ${member.displayName}`)
    }
    const yaml = await loadHooksAsync(member.checkoutPath)
    const script = getEffectiveHooksFromConfig(owner, yaml)?.scripts.setup
    if (!script) {
      continue
    }
    const shared = getSetupTrustContent(yaml)
    const policy = resolveHookCommandSourcePolicy(owner.hookSettings?.commandSourcePolicy, {
      hasLocalScript: Boolean(owner.hookSettings?.scripts.setup?.trim())
    })
    if (shared && policy !== 'local-only' && !hashes.has(hashOrcaHookTrustContent(shared))) {
      needsApproval = true
    }
    steps.push({ ...member, script })
  }
  const script = buildChainedTaskFolderSetupScript({
    anchorScript: undefined,
    companionSteps: steps
  })
  if (script && needsApproval) {
    const contentHash = hashOrcaHookTrustContent(script)
    if (!hashes.has(contentHash)) {
      return { mismatch: { scriptContent: script, contentHash } }
    }
  }
  return { script }
}
