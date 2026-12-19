import { InFlightPromiseDedupe } from '../../shared/concurrency/in-flight-promise-dedupe'
import { mapWithConcurrencyUntilFailure } from '../../shared/concurrency/map-with-concurrency'
import type { HostedReviewInfo } from '../../shared/source-control/hosted-review/hosted-review-contracts'
import type {
  ForgeReviewByNumberInput,
  ForgeReviewForBranchInput
} from '../source-control/forge-provider'
import { codeCommitRequest, CodeCommitError, withCodeCommitRegion } from './codecommit-cli'
import { pullRequestPage, readCodeCommitPullRequest } from './pull-request-response'
import { resolveCodeCommitTarget, type CodeCommitTarget } from './repository-ref'

const pendingReads = new InFlightPromiseDedupe<unknown>()
const CONCURRENCY = 3

async function loadRepository(input: ForgeReviewByNumberInput | ForgeReviewForBranchInput) {
  const repository = input.preparedCodeCommit ?? (await resolveCodeCommitTarget(input))
  if (!repository) {
    throw new CodeCommitError('unavailable')
  }
  const target = await withCodeCommitRegion(repository)
  const scope = JSON.stringify([input.executionHostId, input.repoPath, target])
  return { target, scope }
}

async function byNumber(target: CodeCommitTarget, scope: string, number: number) {
  const response = await pendingReads.run(`${scope}:pr:${number}`, () =>
    codeCommitRequest(target, 'get-pull-request', { pullRequestId: String(number) })
  )
  return readCodeCommitPullRequest(target, response, number)
}

async function linkedByNumber(target: CodeCommitTarget, scope: string, number: number) {
  try {
    return await byNumber(target, scope, number)
  } catch (error) {
    if (error instanceof CodeCommitError && error.kind === 'not_found') {
      return null
    }
    throw error
  }
}

export async function getCodeCommitPullRequest(
  input: ForgeReviewByNumberInput
): Promise<HostedReviewInfo | null> {
  const { target, scope } = await loadRepository(input)
  return (await linkedByNumber(target, scope, input.number))?.review ?? null
}

export async function getCodeCommitPullRequestForBranch(
  input: ForgeReviewForBranchInput
): Promise<HostedReviewInfo | null> {
  const { target, scope } = await loadRepository(input)
  const { branch, creationBaseBranch, linkedReviewNumber } = input
  if (linkedReviewNumber && !creationBaseBranch) {
    // A saved ID can be absent after switching profiles or regions. Look up the branch there.
    const linked = await linkedByNumber(target, scope, linkedReviewNumber)
    if (linked && (!branch || linked.source === branch)) {
      return linked.review
    }
  }
  if (!branch) {
    return null
  }

  // ListPullRequests only returns IDs. A partial scan cannot prove that the branch is free.
  const seen = new Set<string>()
  const deadline = Date.now() + 90_000
  let nextToken: string | undefined
  do {
    const response = await pendingReads.run(`${scope}:open:${nextToken ?? ''}`, () =>
      codeCommitRequest(target, 'list-pull-requests', {
        repositoryName: target.repositoryName,
        pullRequestStatus: 'OPEN',
        maxResults: 100,
        nextToken
      })
    )
    const page = pullRequestPage.safeParse(response)
    if (!page.success) {
      throw new CodeCommitError('unavailable')
    }
    const ids = page.data.pullRequestIds
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      if (Date.now() >= deadline) {
        throw new CodeCommitError('unavailable')
      }
      const batch = await mapWithConcurrencyUntilFailure(
        ids.slice(i, i + CONCURRENCY),
        CONCURRENCY,
        (id) => byNumber(target, scope, id)
      )
      const match = batch.find(
        ({ source, review }) =>
          source === branch &&
          review.state === 'open' &&
          (!creationBaseBranch || creationBaseBranch === review.baseRefName)
      )
      if (match) {
        return match.review
      }
    }
    nextToken = page.data.nextToken
    if (nextToken) {
      if (seen.has(nextToken) || Date.now() >= deadline) {
        throw new CodeCommitError('unavailable')
      }
      seen.add(nextToken)
    }
  } while (nextToken)
  return null
}
