import { createPairedE2EEFramingPolicy } from '../../src/shared/remote-runtime/e2ee/paired-e2ee-framing-policy'

// Harmony has no legacy installations. Require v2 even on first pairing.
export function createDirectE2EEFramingPolicy(publicKey) {
  return createPairedE2EEFramingPolicy(publicKey, {
    hydrate: async () => {},
    isLatched: () => true,
    latch: () => {}
  })
}
