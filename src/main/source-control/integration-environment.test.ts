import { expect, it } from 'vitest'
import { integrationEnvValue } from './integration-environment'

it('keeps an integration endpoint and credentials in the same environment namespace', () => {
  const env = { ORCA_GITEA_TOKEN: 'legacy', ORCAX_GITEA_API_BASE_URL: 'https://host.example' }
  expect(integrationEnvValue('GITEA', 'TOKEN', env)).toBeNull()
  expect(
    integrationEnvValue('GITEA', 'API_BASE_URL', {
      ORCA_GITEA_API_BASE_URL: 'https://old.example',
      ORCAX_GITEA_TOKEN: 'new'
    })
  ).toBeNull()
  expect(integrationEnvValue('GITEA', 'TOKEN', { ...env, ORCAX_GITEA_TOKEN: 'new' })).toBe('new')
})
