import { expect, it } from 'vitest'
import { readCodeCommitPullRequest } from './pull-request-response'

it('never attaches an account-wide PR number to a different repository or requested ID', () => {
  const response = {
    pullRequest: {
      pullRequestId: '73',
      title: 'Update totals',
      pullRequestStatus: 'CLOSED',
      lastActivityDate: '2026-06-02T12:00:00Z',
      pullRequestTargets: [
        {
          repositoryName: 'Checkout',
          sourceReference: 'refs/heads/feature/totals',
          destinationReference: 'refs/heads/main',
          mergeMetadata: { isMerged: true }
        }
      ]
    }
  }
  const repository = { region: 'eu-west-1', repositoryName: 'Checkout' }
  expect(readCodeCommitPullRequest(repository, response, 73)).toMatchObject({
    source: 'feature/totals',
    review: { number: 73, state: 'merged', baseRefName: 'main' }
  })
  expect(() =>
    readCodeCommitPullRequest({ ...repository, repositoryName: 'checkout' }, response, 73)
  ).toThrow()
  expect(() => readCodeCommitPullRequest(repository, response, 74)).toThrow()
})
