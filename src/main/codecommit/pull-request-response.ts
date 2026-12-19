import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { codeCommitConsoleUrl } from '../../shared/source-control/hosted-review/codecommit-console'
import type { CodeCommitRemote } from '../../shared/git/remotes/codecommit-endpoint'
import type { HostedReviewInfo } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import { isSafeGitRefName } from '../../shared/git/status/git-status-upstream-ref'

const pullRequestId = lazyZodSchema(() =>
  z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .refine(Number.isSafeInteger)
)
const pullRequest = lazyZodSchema(() =>
  z.object({
    pullRequestId,
    pullRequestStatus: z.enum(['OPEN', 'CLOSED']),
    title: z.string(),
    lastActivityDate: z.union([z.string(), z.number()]),
    pullRequestTargets: z.tuple([
      z.object({
        repositoryName: z.string(),
        sourceReference: z.string(),
        destinationReference: z.string(),
        sourceCommit: z.string().optional(),
        mergeMetadata: z.object({ isMerged: z.boolean().optional() }).optional()
      })
    ])
  })
)

export const pullRequestPage = lazyZodSchema(() =>
  z.object({
    pullRequestIds: z.array(pullRequestId),
    nextToken: z.string().optional()
  })
)

function branchName(ref: string): string {
  if (!ref.startsWith('refs/heads/') || !isSafeGitRefName(ref)) {
    throw new Error('Unexpected AWS CodeCommit branch reference.')
  }
  return ref.slice('refs/heads/'.length)
}

export function readCodeCommitPullRequest(
  repository: CodeCommitRemote,
  response: unknown,
  expectedId?: number
): { source: string; review: HostedReviewInfo } {
  const parsed = pullRequest.safeParse(
    response && typeof response === 'object' && 'pullRequest' in response
      ? response.pullRequest
      : null
  )
  if (!parsed.success) {
    throw new Error('Invalid AWS CodeCommit pull request response.')
  }
  const pr = parsed.data
  const [target] = pr.pullRequestTargets
  if (
    target.repositoryName !== repository.repositoryName ||
    (expectedId !== undefined && expectedId !== pr.pullRequestId)
  ) {
    throw new Error('AWS CodeCommit returned a pull request from a different repository or ID.')
  }
  const updated =
    typeof pr.lastActivityDate === 'number' ? pr.lastActivityDate * 1000 : pr.lastActivityDate
  const state = target.mergeMetadata?.isMerged
    ? 'merged'
    : pr.pullRequestStatus === 'OPEN'
      ? 'open'
      : 'closed'
  return {
    source: branchName(target.sourceReference),
    review: {
      provider: 'codecommit',
      number: pr.pullRequestId,
      title: pr.title,
      state,
      url: codeCommitConsoleUrl(repository, { number: pr.pullRequestId }),
      status: 'neutral',
      mergeable: 'UNKNOWN',
      updatedAt: new Date(updated).toISOString(),
      headSha: target.sourceCommit,
      baseRefName: branchName(target.destinationReference)
    }
  }
}
