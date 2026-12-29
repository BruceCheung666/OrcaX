import { expect, it } from 'vitest'
import { parseWorkspaceReferenceUrl } from '../../workspace-attachments/workspace-reference-identity'
import { codeCommitConsoleUrl, parseCodeCommitPullRequestUrl } from './codecommit-console'

it('round-trips PR links through workspace references without losing the region or repository case', () => {
  const repository = { region: 'eu-west-1', repositoryName: 'OrderService' }
  const url = codeCommitConsoleUrl(repository, { number: 42 })
  expect(url).toBe(
    'https://eu-west-1.console.aws.amazon.com/codesuite/codecommit/repositories/OrderService/pull-requests/42?region=eu-west-1'
  )
  const saved = parseWorkspaceReferenceUrl(url.replace('42?', '42/activity?'))
  expect(saved).toEqual({ provider: 'codecommit', type: 'pr', number: 42, url })
  expect(parseCodeCommitPullRequestUrl(saved.url ?? '')).toEqual({ ...repository, number: 42 })
  expect(
    parseCodeCommitPullRequestUrl(url.replace('region=eu-west-1', 'region=us-east-1'))
  ).toBeNull()
  expect(parseCodeCommitPullRequestUrl(url.replace('.com/', '.com.example.org/'))).toBeNull()
})
