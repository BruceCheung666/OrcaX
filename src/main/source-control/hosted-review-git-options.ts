import type { ResolvedCodeCommitTarget } from './codecommit/codecommit-cli'
import type { GitAdmissionTier } from '../../shared/rpc-contract/source-control/git-admission-tier-params'
import type { CodeCommitSettings } from '#shared/git/remotes/codecommit-settings'
import type { GhAccountBinding } from '../../shared/github/accounts/account-binding'

export type HostedReviewLocalGitOptions = {
  wslDistro?: string
  admissionTier?: GitAdmissionTier
  ghAccount?: GhAccountBinding
  codeCommit?: CodeCommitSettings
}

export type HostedReviewExecutionOptions = {
  localGitExecOptions?: HostedReviewLocalGitOptions
  /** Resolved by the host for this preflight only, never supplied by a client. */
  preparedCodeCommit?: ResolvedCodeCommitTarget
  /** Configured Orca shared links are clean only when untracked real symlinks, never user files. */
  sharedLinks?: { repoPath: string; paths: readonly string[] }
}

export function getHostedReviewLocalGitOptions(
  options: HostedReviewExecutionOptions = {}
): HostedReviewLocalGitOptions {
  const wslDistro = options.localGitExecOptions?.wslDistro
  const admissionTier = options.localGitExecOptions?.admissionTier
  const ghAccount = options.localGitExecOptions?.ghAccount
  const codeCommit = options.localGitExecOptions?.codeCommit
  return {
    ...(wslDistro ? { wslDistro } : {}),
    ...(admissionTier ? { admissionTier } : {}),
    ...(ghAccount ? { ghAccount } : {}),
    ...(codeCommit ? { codeCommit } : {})
  }
}

export function hasHostedReviewLocalGitOptions(
  options: HostedReviewExecutionOptions = {}
): boolean {
  return Object.keys(getHostedReviewLocalGitOptions(options)).length > 0
}
