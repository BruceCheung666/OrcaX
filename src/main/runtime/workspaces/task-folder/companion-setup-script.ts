import { projectYamlPath } from '../../../../shared/workspace-setup/project-yaml-path'
import fs from 'node:fs/promises'
import path from 'node:path'
import { nativeWindowsPathToPosixShellPath } from '../../../../shared/agent-launch/startup/setup-runner-command'
import { toLinuxPath } from '../../../../shared/file-access/wsl-paths'
import { scriptDeclaresPosixShell } from '../../../../shared/workspace-setup/setup-script-shebang'
import type { TaskFolderMemberCheckout } from '../../../../shared/project/task-folder/task-folder-types'
import type { WorkspaceHookOwner } from '../../../../shared/workspace-setup/hooks/workspace-hook-owner'
import type { SetupDecision, SetupTrustMismatch } from '../../../../shared/worktree/create-types'
import type { ApprovedSetupHashes } from '../../../../shared/worktree/creation/approved-setup-hashes'
import { resolveHookCommandSourcePolicy } from '../../../../shared/workspace-setup/hooks/hook-command-source-policy'
import { parseOrcaYaml } from '../../../../shared/workspace-setup/orca-yaml'
import { hashOrcaHookTrustContent } from '../../../workspace-hooks/created-worktree-setup-trust'
import { buildPosixRunnerScript } from '../../../workspace-hooks/setup-runner-script-text'

export type CompanionSetupStep = {
  memberId: string
  displayName: string
  sourcePath: string
  checkoutPath: string
  script: string
}

export type ResolveCompanionSetupResult = {
  steps: CompanionSetupStep[]
  untrustedMismatch?: SetupTrustMismatch
}

function shellSingleQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

function sanitizeWindowsCmdEnvValue(value: string): string {
  return value.replaceAll(/["\r\n]/g, '').replaceAll('%', '%%')
}

function escapeWindowsCmdEchoText(value: string): string {
  return value.replaceAll(/([&|<>^%!])/g, '^$1').replaceAll(/[\r\n]/g, ' ')
}

function windowsCmdQuote(value: string): string {
  return `"${value.replaceAll(/["\r\n]/g, '').replaceAll('%', '%%')}"`
}

async function readCompanionSetupScript(checkoutPath: string): Promise<string | null> {
  try {
    const raw = await fs.readFile(await projectYamlPath(checkoutPath), 'utf8')
    const script = parseOrcaYaml(raw)?.scripts?.setup?.trim()
    return script || null
  } catch {
    return null
  }
}

/** Collect trust-checked `orca.yaml` setup scripts for companion primary git members. */
export async function resolveTrustedCompanionSetupSteps(args: {
  anchorRepo: WorkspaceHookOwner
  anchorCheckoutPath: string
  members: readonly TaskFolderMemberCheckout[]
  setupDecision: SetupDecision | undefined
  approved: ApprovedSetupHashes
  getRegisteredMemberRepo?: (repoId: string) => WorkspaceHookOwner | undefined
}): Promise<ResolveCompanionSetupResult> {
  if (args.setupDecision === 'skip') {
    return { steps: [] }
  }
  const anchorPolicy = resolveHookCommandSourcePolicy(
    args.anchorRepo.hookSettings?.commandSourcePolicy,
    { hasLocalScript: Boolean(args.anchorRepo.hookSettings?.scripts.setup?.trim()) }
  )
  if (anchorPolicy === 'local-only') {
    return { steps: [] }
  }

  const normalizedAnchor = path.resolve(args.anchorCheckoutPath)
  const hasApprovalFilter =
    args.approved.approvedSetupHash !== undefined ||
    (args.approved.approvedSetupHashes?.length ?? 0) > 0
  const steps: CompanionSetupStep[] = []

  for (const member of args.members) {
    if (
      member.kind !== 'git' ||
      member.mode === 'existing' ||
      path.resolve(member.checkoutPath) === normalizedAnchor
    ) {
      continue
    }
    const registeredRepo = member.repoId ? args.getRegisteredMemberRepo?.(member.repoId) : undefined
    if (registeredRepo) {
      const memberPolicy = resolveHookCommandSourcePolicy(
        registeredRepo.hookSettings?.commandSourcePolicy,
        { hasLocalScript: Boolean(registeredRepo.hookSettings?.scripts.setup?.trim()) }
      )
      if (memberPolicy === 'local-only') {
        continue
      }
    }

    const script = await readCompanionSetupScript(member.checkoutPath)
    if (!script) {
      continue
    }

    const contentHash = hashOrcaHookTrustContent(script)
    const approved =
      hasApprovalFilter &&
      (contentHash === args.approved.approvedSetupHash ||
        args.approved.approvedSetupHashes?.includes(contentHash) === true)
    if (!approved) {
      // Always fail closed: companion orca.yaml scripts require explicit hash approval.
      return { steps: [], untrustedMismatch: { contentHash, scriptContent: script } }
    }

    steps.push({
      memberId: member.memberId,
      displayName: member.displayName,
      sourcePath: member.sourcePath,
      checkoutPath: member.checkoutPath,
      script
    })
  }

  return { steps }
}

/** Combine an optional anchor setup script with companion repo setup scripts in one runner script. */
export function buildChainedTaskFolderSetupScript(args: {
  anchorScript: string | undefined
  companionSteps: readonly CompanionSetupStep[]
  platform?: NodeJS.Platform
  wsl?: boolean
}): string | undefined {
  const { anchorScript, companionSteps, platform = process.platform, wsl } = args
  if (companionSteps.length === 0) {
    return anchorScript
  }

  const windows = platform === 'win32' && !wsl
  const scripts = windows ? companionSteps.map((step) => step.script) : []
  if (windows && anchorScript?.trim()) {
    scripts.push(anchorScript)
  }
  const gitBash = scripts.some(scriptDeclaresPosixShell)
  const blocks: string[] = []
  const subroutines: string[] = []
  if (gitBash) {
    if (!scripts.every(scriptDeclaresPosixShell)) {
      throw new Error('Cannot combine Windows cmd and Bash setup scripts in one workspace.')
    }
    blocks.push('#!/usr/bin/env bash')
  }
  if (anchorScript?.trim()) {
    blocks.push(anchorScript)
  }

  const shellPath = (value: string) =>
    shellSingleQuote(
      wsl ? toLinuxPath(value) : gitBash ? nativeWindowsPathToPosixShellPath(value) : value
    )
  for (const step of companionSteps) {
    if (windows && !gitBash) {
      // An explicit exit /b in a successful step must return to the next step.
      const label = `orca_setup_step_${subroutines.length}`
      subroutines.push(`:${label}\r\n${step.script}\r\ngoto :eof`)
      blocks.push(
        [
          `echo ==^> [${escapeWindowsCmdEchoText(step.displayName)}] Running setup script`,
          'setlocal',
          `pushd ${windowsCmdQuote(step.checkoutPath)} || exit /b 1`,
          `set "ORCAX_ROOT_PATH=${sanitizeWindowsCmdEnvValue(step.sourcePath)}"`,
          `set "ORCA_ROOT_PATH=${sanitizeWindowsCmdEnvValue(step.sourcePath)}"`,
          `set "ORCAX_WORKTREE_PATH=${sanitizeWindowsCmdEnvValue(step.checkoutPath)}"`,
          `set "ORCA_WORKTREE_PATH=${sanitizeWindowsCmdEnvValue(step.checkoutPath)}"`,
          `call :${label}`,
          'popd',
          'endlocal'
        ].join('\r\n')
      )
    } else {
      const checkout = shellPath(step.checkoutPath)
      blocks.push(
        [
          `printf '\\n==> [%s] Running setup script\\n' ${shellSingleQuote(step.displayName)}`,
          '(',
          `  cd ${checkout} || exit 1`,
          `  export ORCAX_ROOT_PATH=${shellPath(step.sourcePath)}`,
          `  export ORCA_ROOT_PATH=${shellPath(step.sourcePath)}`,
          `  export ORCAX_WORKTREE_PATH=${checkout}`,
          `  export ORCA_WORKTREE_PATH=${checkout}`,
          scriptDeclaresPosixShell(step.script) ? buildPosixRunnerScript(step.script) : step.script,
          ')'
        ].join('\n')
      )
    }
  }

  return subroutines.length
    ? [...blocks, 'goto :eof', ...subroutines].join('\r\n')
    : blocks.join('\n\n')
}
