import { expect, it } from 'vitest'
import { parseCodeCommitRemote } from '#shared/git/remotes/codecommit-remote'
import { parseGiteaRepoRef } from '../../gitea/repository-ref'
import { parseRemoteProjectRefCandidate } from '../../gitlab/projects/project-ref-parser'

it('keeps the Git helper region and profile out of self-hosted SSH repository lookups', () => {
  const url = 'codecommit::us-west-2://staging@OrderService'
  expect(parseCodeCommitRemote(url)).toEqual({
    repositoryName: 'OrderService',
    region: 'us-west-2',
    profile: 'staging'
  })
  expect(parseGiteaRepoRef(url)).toBeNull()
  expect(parseRemoteProjectRefCandidate(url)).toBeNull()
})

it('only routes exact CodeCommit endpoints and unambiguous repository paths to AWS', () => {
  const host = 'git-codecommit.cn-north-1.amazonaws.com.cn'
  expect(parseCodeCommitRemote(`ssh://user@${host}/v1/repos/OrderService`)).toEqual({
    region: 'cn-north-1',
    repositoryName: 'OrderService'
  })
  expect(parseCodeCommitRemote(`https://${host}.example.org/v1/repos/OrderService`)).toBeNull()
  expect(parseCodeCommitRemote(`https://${host}/v1/repos/ops/../OrderService`)).toBeNull()
  expect(parseCodeCommitRemote('codecommit://--region@OrderService')).toBeNull()
})
