import { vi } from 'vitest'
import type * as ServicePolicy from './orcax-service-policy'

// Exercise the upstream implementation only in suites with local test doubles.
vi.mock('./orcax-service-policy', async (importOriginal) => {
  const { orcaxServices } = await importOriginal<typeof ServicePolicy>()
  return {
    orcaxServices: { ...orcaxServices, accounts: true, cloudSharing: true, hostedConnectors: true }
  }
})
