import { randomUUID } from 'node:crypto'
import type { ExecutionHostId } from '../../shared/execution-host/execution-host'
import type {
  CreateHostedReviewInput,
  CreateHostedReviewResult
} from '../../shared/source-control/hosted-review/hosted-review-contracts'
import {
  normalizeHostedReviewBaseRef,
  normalizeHostedReviewHeadRef
} from '../../shared/source-control/hosted-review/hosted-review-refs'
import { getCurrentBranchAndHead } from '../source-control/hosted-review-creation-git-state'
import { hostedReviewSshConnectionId } from '../source-control/hosted-review-execution-host'
import type { HostedReviewExecutionOptions } from '../source-control/hosted-review-git-options'
import { readHostedPullRequestTemplate } from '../source-control/pull-request-template'
import { codeCommitRequest, CodeCommitError, resolveCodeCommitCliTarget } from './codecommit-cli'
import { CODECOMMIT_TARGET_CHANGED, resolveCodeCommitTarget } from './repository-ref'
import { readCodeCommitPullRequest } from './pull-request-response'

function creationFailed(error: unknown, submitted: boolean): CreateHostedReviewResult {
  if (error instanceof CodeCommitError) {
    switch (error.kind) {
      case 'unavailable':
        break
      case 'auth':
        return {
          ok: false,
          code: 'auth_required',
          reason: 'auth_required',
          error: 'Check the AWS CLI profile, sign-in and CodeCommit permissions on this host.'
        }
      case 'not_found':
        return {
          ok: false,
          code: 'validation',
          reason: 'repository_not_found',
          error: 'The AWS CodeCommit repository was not found in this account and region.'
        }
      case 'rejected':
        return {
          ok: false,
          code: 'validation',
          reason: 'rejected',
          error:
            'AWS CodeCommit rejected the pull request. Check both branches and the title and description.'
        }
    }
  }
  return submitted
    ? {
        ok: false,
        code: 'unknown_completion',
        reason: 'creation_unconfirmed',
        error: 'AWS CodeCommit may have created the pull request. Refresh before retrying.'
      }
    : {
        ok: false,
        code: 'validation',
        reason: 'branch_status_unverified',
        error: 'Could not verify the AWS CodeCommit branch.'
      }
}

export async function createCodeCommitPullRequest(
  repoPath: string,
  input: CreateHostedReviewInput,
  executionHostId: ExecutionHostId,
  options: HostedReviewExecutionOptions = {}
): Promise<CreateHostedReviewResult> {
  if (input.draft) {
    return {
      ok: false,
      code: 'validation',
      error: 'AWS CodeCommit cannot create draft pull requests.'
    }
  }
  const base = normalizeHostedReviewBaseRef(input.base)
  const title = input.title.trim()
  const description =
    input.useTemplate && !input.body?.trim()
      ? await readHostedPullRequestTemplate(repoPath, hostedReviewSshConnectionId(executionHostId))
      : (input.body ?? '')
  if (Array.from(title).length > 150 || Array.from(description).length > 10_240) {
    return {
      ok: false,
      code: 'validation',
      reason: 'codecommit_text_limit',
      error: 'AWS CodeCommit allows 150 characters in the title and 10,240 in the description.'
    }
  }

  let submitted = false
  try {
    const repository = await resolveCodeCommitTarget({ repoPath, executionHostId, ...options })
    if (!repository) {
      return {
        ok: false,
        code: 'unsupported_provider',
        reason: 'unsupported_provider',
        error: 'An AWS CodeCommit origin is required.'
      }
    }
    const target = await resolveCodeCommitCliTarget(repository)
    if (
      input.expectedCodeCommitTarget !== undefined &&
      target.preview.key !== input.expectedCodeCommitTarget
    ) {
      return CODECOMMIT_TARGET_CHANGED
    }
    if (!target.region) {
      throw new CodeCommitError('auth')
    }
    const { branch, headOid } = await getCurrentBranchAndHead(repoPath, executionHostId, options)
    const head = input.head ? normalizeHostedReviewHeadRef(input.head) : branch
    if (!title || !base || !head) {
      return {
        ok: false,
        code: 'validation',
        reason: 'base_head_title_required',
        error: 'A title, source branch and destination branch are required.'
      }
    }
    if (base === head) {
      return {
        ok: false,
        code: 'validation',
        reason: 'same_base_branch',
        error: 'The source and destination branches must differ.'
      }
    }
    const { repositoryName } = target
    // An SSH or HTTPS Git identity can name a different account than the AWS CLI profile.
    const remote = await codeCommitRequest(target, 'get-branch', {
      repositoryName,
      branchName: head
    })
    const tip = remote && typeof remote === 'object' && 'branch' in remote ? remote.branch : null
    if (
      !headOid ||
      head !== branch ||
      !tip ||
      typeof tip !== 'object' ||
      !('branchName' in tip) ||
      tip.branchName !== head ||
      !('commitId' in tip) ||
      tip.commitId !== headOid
    ) {
      return {
        ok: false,
        code: 'validation',
        reason: 'codecommit_branch_mismatch',
        error:
          'The AWS CodeCommit source branch does not match the checkout. Check the profile and refresh before creating a pull request.'
      }
    }
    submitted = true
    const result = await codeCommitRequest(target, 'create-pull-request', {
      title,
      ...(description ? { description } : {}),
      targets: [{ repositoryName, sourceReference: head, destinationReference: base }],
      clientRequestToken: randomUUID()
    })
    const { review, source } = readCodeCommitPullRequest(target, result)
    if (source !== head || review.baseRefName !== base) {
      return creationFailed(null, true)
    }
    return { ok: true, number: review.number, url: review.url }
  } catch (error) {
    return creationFailed(error, submitted)
  }
}
