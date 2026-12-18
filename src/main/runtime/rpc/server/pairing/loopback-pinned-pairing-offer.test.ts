import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OrcaRuntimeService } from '../../../orca-runtime'
import { OrcaRuntimeRpcServer } from '../runtime-rpc'
import { createOwnerPairingOffer } from './pairing-offer-requests'

describe('pairing a loopback-pinned server', () => {
  it('rejects legacy relay requests and never widens a loopback listener', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-loopback-pinned-pairing-'))
    const server = new OrcaRuntimeRpcServer({
      runtime: new OrcaRuntimeService(),
      userDataPath,
      enableWebSocket: true,
      wsPort: 0,
      pinnedBindHost: '127.0.0.1'
    })
    await server.start()
    const noRouteLookup = async (): Promise<null> => null
    try {
      const relayOffer = await createOwnerPairingOffer(
        server,
        { scope: 'mobile', relay: true },
        noRouteLookup
      )
      expect(relayOffer).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })
      const lanOffer = await createOwnerPairingOffer(server, { scope: 'mobile' }, noRouteLookup)
      expect(lanOffer).toMatchObject({ available: false, reason: 'invalid_advertised_endpoint' })

      expect(new URL(server.getWebSocketEndpoint()!).hostname).toBe('127.0.0.1')
    } finally {
      await server.stop()
      rmSync(userDataPath, { recursive: true, force: true })
    }
  })
})
