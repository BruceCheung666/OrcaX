import { expect, it } from 'vitest'
import { parseCodeCommitRemote } from './codecommit-remote'
import { applyCodeCommitSettings, normalizeCodeCommitSettings } from './codecommit-settings'

it('overrides only the configured selectors without changing a cached CodeCommit origin', () => {
  const remote = parseCodeCommitRemote('codecommit::us-west-2://sandbox@Orders')!
  expect(
    applyCodeCommitSettings(
      remote,
      normalizeCodeCommitSettings({ profile: ' Team.Dev ', region: '' })
    )
  ).toEqual({
    repositoryName: 'Orders',
    profile: 'Team.Dev',
    region: 'us-west-2'
  })
  expect(
    applyCodeCommitSettings(remote, normalizeCodeCommitSettings({ region: ' EU-WEST-1 ' }))
  ).toEqual({
    repositoryName: 'Orders',
    profile: 'sandbox',
    region: 'eu-west-1'
  })
  expect(applyCodeCommitSettings(remote)).toEqual({
    repositoryName: 'Orders',
    profile: 'sandbox',
    region: 'us-west-2'
  })
})

it('rejects a malformed selection as a unit and keeps only profile and region names', () => {
  expect(
    normalizeCodeCommitSettings({ profile: '--no-sign-request', region: 'us-west-2' })
  ).toBeUndefined()
  expect(
    normalizeCodeCommitSettings({ profile: 'team', region: 'https://example.org' })
  ).toBeUndefined()
  expect(normalizeCodeCommitSettings({ profile: 'team', extra: 'ignored' })).toEqual({
    profile: 'team'
  })
})
