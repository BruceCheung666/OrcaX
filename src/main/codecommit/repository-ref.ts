import type { CreateHostedReviewResult } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { parseCodeCommitRemote } from '../../shared/git/remotes/codecommit-remote'
import type { CodeCommitRemote } from '../../shared/git/remotes/codecommit-endpoint'
import { applyCodeCommitSettings } from '../../shared/git/remotes/codecommit-settings'
import { createRemoteRefProbeCache } from '../git/remotes/remote-ref-probe-cache'
import type { ForgeProviderRepositoryContext } from '../source-control/forge-provider'
import { hostedReviewSshConnectionId } from '../source-control/hosted-review-execution-host'
import { getHostedReviewLocalGitOptions } from '../source-control/hosted-review-git-options'

export const CODECOMMIT_TARGET_CHANGED: CreateHostedReviewResult = {
  ok: false,
  code: 'validation',
  reason: 'codecommit_target_changed',
  error:
    'The CodeCommit repository, AWS profile or region changed. Refresh and check the target before creating the pull request.'
}

const origins = createRemoteRefProbeCache(parseCodeCommitRemote)
export type CodeCommitTarget = CodeCommitRemote & {
  cwd?: string
  wslDistro?: string
}

export async function resolveCodeCommitTarget(
  context: ForgeProviderRepositoryContext
): Promise<CodeCommitTarget | null> {
  const connectionId = hostedReviewSshConnectionId(context.executionHostId)
  const options = getHostedReviewLocalGitOptions(context)
  const ref = await origins.get(context.repoPath, 'origin', connectionId, options)
  if (!ref) {
    return null
  }
  // SSH bridges route Git reads only. The CLI runs on the owning Orca runtime.
  const target = applyCodeCommitSettings(ref, options.codeCommit)
  return connectionId ? target : { ...target, cwd: context.repoPath, wslDistro: options.wslDistro }
}
