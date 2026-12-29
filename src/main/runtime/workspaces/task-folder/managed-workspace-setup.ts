import { getHookWslContext } from '../../../workspace-hooks/hook-runtime-target'
import path from 'node:path'
import { resolveSetupScriptRunner } from '../../../workspace-hooks/worktree-runner-script'
import { scopeHooksToRepoKind } from '#shared/folder-workspaces/folder-workspace-hooks'
import { isFolderRepo } from '#shared/repository/repo-kind'
import type { WorkspaceMember } from '#shared/workspace/workspace'
import type { WorkspaceHookOwner } from '#shared/workspace-setup/hooks/workspace-hook-owner'
import type {
  OrcaHooks,
  SetupAgentStartupPolicy
} from '#shared/workspace-setup/orca-yaml-hook-types'
import type { ApprovedSetupHashes } from '#shared/worktree/creation/approved-setup-hashes'
import type { SetupDecision, SetupTrustMismatch } from '#shared/worktree/create-types'
import { resolveHookCommandSourcePolicy } from '#shared/workspace-setup/hooks/hook-command-source-policy'
import { getSetupTrustContent } from '#shared/workspace-setup/hooks/orca-hook-setup-config'
import {
  getEffectiveHooksFromConfig,
  getEffectiveSetupRunPolicy
} from '../../../workspace-hooks/effective-hook-config'
import { hashOrcaHookTrustContent } from '../../../workspace-hooks/created-worktree-setup-trust'
import { loadHooksAsync } from '../../../workspace-hooks/hooks'
import type { SetupRunnerShell } from '#shared/agent-launch/startup/setup-runner-command'
import type { HookRuntimeTarget } from '../../../workspace-hooks/hook-runtime-target'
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

export async function resolveManagedWorkspaceSetup(args: {
  rootPath: string
  runtimeTarget?: HookRuntimeTarget
  setupShell?: SetupRunnerShell
  project: WorkspaceHookOwner
  workspace: ManagedWorkspaceSetup
  decision: SetupDecision
  approved: ApprovedSetupHashes | { approvedScriptHash: string }
}): Promise<{
  script?: string
  mismatch?: SetupTrustMismatch
  setupAgentStartupPolicy?: SetupAgentStartupPolicy
}> {
  const { rootPath, project, workspace, decision, approved } = args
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
  // After a prompt the entire script must still match, even if its last shared hook disappeared.
  const rechecking = 'approvedScriptHash' in approved
  const hashes = new Set(
    rechecking
      ? [approved.approvedScriptHash]
      : [approved.approvedSetupHash, ...(approved.approvedSetupHashes ?? [])]
  )
  let needsApproval = rechecking
  const shouldInclude = (owner: WorkspaceHookOwner) =>
    decision === 'run' || getEffectiveSetupRunPolicy(owner) === 'run-by-default'

  function addStep(
    owner: WorkspaceHookOwner,
    step: Omit<CompanionSetupStep, 'script'>,
    yaml: OrcaHooks | null
  ): void {
    const script = getEffectiveHooksFromConfig(owner, yaml)?.scripts.setup
    if (!script) {
      return
    }
    const shared = getSetupTrustContent(yaml)
    const policy = resolveHookCommandSourcePolicy(owner.hookSettings?.commandSourcePolicy, {
      hasLocalScript: Boolean(owner.hookSettings?.scripts.setup?.trim())
    })
    if (shared && policy !== 'local-only' && !hashes.has(hashOrcaHookTrustContent(shared))) {
      needsApproval = true
    }
    steps.push({ ...step, script })
  }

  // Folder and standalone projects own the root. A Git project runs only in its selected checkout.
  let projectHooks: OrcaHooks | null = null
  if (isFolderRepo(project) && shouldInclude(project)) {
    projectHooks = scopeHooksToRepoKind(project, await loadHooksAsync(project.path))
    addStep(
      project,
      {
        memberId: project.id,
        displayName: project.displayName,
        sourcePath: project.path,
        checkoutPath: root.rootPath
      },
      projectHooks
    )
  }

  for (const member of workspace.members) {
    if (member.kind !== 'git' || member.mode === 'existing') {
      continue
    }
    const registered = member.repoId && workspace.getRegisteredMemberRepo(member.repoId)
    const owner: WorkspaceHookOwner =
      registered && registered.path === member.sourcePath
        ? registered
        : { id: member.memberId, path: member.sourcePath, displayName: member.displayName }
    if (!(await verifyGitMemberCheckoutDir(root, member.checkoutPath, member.displayName))) {
      throw new Error(`Missing workspace checkout: ${member.displayName}`)
    }
    if (!shouldInclude(owner)) {
      continue
    }
    addStep(owner, member, await loadHooksAsync(member.checkoutPath))
  }
  const wsl = await getHookWslContext(root.rootPath, args.runtimeTarget, [
    project.path,
    ...steps.flatMap((step) => [step.sourcePath, step.checkoutPath])
  ])
  const script = buildChainedTaskFolderSetupScript({
    anchorScript: undefined,
    resolveRunner: (script) => resolveSetupScriptRunner(script, wsl, args.setupShell),
    companionSteps: steps
  })
  if (script && needsApproval) {
    const contentHash = hashOrcaHookTrustContent(script)
    if (!hashes.has(contentHash)) {
      return { mismatch: { scriptContent: script, contentHash } }
    }
  }
  return { script, setupAgentStartupPolicy: projectHooks?.setupAgentStartupPolicy }
}
