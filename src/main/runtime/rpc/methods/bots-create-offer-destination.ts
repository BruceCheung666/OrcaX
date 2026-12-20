import { z } from 'zod'
import { tuiAgentDisplayName } from '../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { BOTS_CREATE_RUNTIME_CAPABILITY } from '../../../../shared/bot-runtime-capabilities'
import { THIRD_PARTY_CODEX } from '../../../../shared/agent-launch/catalog/agent-destination'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import { BotOfferProviders } from '../../../../shared/bots/bot-offer-providers'
import type { BotAgent } from '../../../../shared/bot-types'
import { RuntimeHostDescriptorSchema } from '../../../../shared/remote-runtime/host-status/runtime-host-descriptor'
import { RuntimeEnvironmentStoreError } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-records'
import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { onRuntimeEnvironmentTransportGenerationRetired } from '../../../ipc/runtime-environments/connections/runtime-environment-transport-generation'
import {
  isRuntimeEnvironmentManuallyDisconnected,
  runtimeEnvironmentManualDisconnectCount
} from '../../../ipc/runtime-environments/connectivity/runtime-environment-manual-disconnect'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { OrchestrationWorkerServer } from '../../orchestration/federation/environment-transport'
import type { BotOfferDestination } from '../../../../shared/bots/bot-proposal'
import { InvalidArgumentError } from '../core'

const OfferDestinationStatus = lazyZodSchema(() =>
  z.object({
    capabilities: z.array(z.string()).optional(),
    hostDescriptor: RuntimeHostDescriptorSchema.pick({ installationId: true }).optional()
  })
)
const OfferDestinationAgents = lazyZodSchema(() =>
  z.object({
    agents: z.array(z.string()),
    codexProviderChoices: BotOfferProviders.optional(),
    unavailable: z.record(z.string(), z.string()).optional(),
    offer: z
      .object({ botsEnabled: z.boolean(), nameTaken: z.boolean(), accountReady: z.boolean() })
      .optional()
  })
)

async function resolveOfferServer(runtime: OrcaRuntimeService, selector: string) {
  try {
    return await runtime.resolveOrchestrationWorkerServer(selector)
  } catch (error) {
    if (error instanceof RuntimeEnvironmentStoreError && error.code === 'invalid_argument') {
      throw new InvalidArgumentError(error.message)
    }
    throw error
  }
}

type CheckedBotOffer = {
  destination: BotOfferDestination
  nameTaken: boolean
  codexProviderChoices?: BotOfferProviders
}

export async function checkBotOfferDestination(
  runtime: OrcaRuntimeService,
  selector: string,
  name: string,
  agent: BotAgent
): Promise<CheckedBotOffer> {
  const server = await resolveOfferServer(runtime, selector)
  const id = server.environmentId
  const disconnects = runtimeEnvironmentManualDisconnectCount(id)
  const disconnected = () =>
    isRuntimeEnvironmentManuallyDisconnected(id) ||
    runtimeEnvironmentManualDisconnectCount(id) !== disconnects
  const failure = () =>
    new RemoteRuntimeClientError(
      'runtime_manually_disconnected',
      `The saved server ${server.name} was disconnected. Connect it before proposing a bot there.`
    )
  if (disconnected()) {
    throw failure()
  }
  const controller = new AbortController()
  const release = onRuntimeEnvironmentTransportGenerationRetired((environmentId) => {
    if (environmentId === id && disconnected()) {
      controller.abort(failure())
    }
  })
  try {
    const result = await readBotOfferDestination(
      runtime,
      server,
      selector,
      name,
      agent,
      controller.signal
    )
    if (disconnected()) {
      throw failure()
    }
    return result
  } finally {
    release()
    controller.abort()
  }
}

async function readBotOfferDestination(
  runtime: OrcaRuntimeService,
  server: OrchestrationWorkerServer,
  selector: string,
  name: string,
  agent: BotAgent,
  signal: AbortSignal
): Promise<CheckedBotOffer> {
  const read = async <T>(method: string, schema: z.ZodType<T>, params?: unknown): Promise<T> => {
    const result = schema.safeParse(
      await runtime.callOrchestrationWorkerServer(
        server.environmentId,
        method,
        params,
        15_000,
        undefined,
        { expectedEnvironmentPairingRevision: server.pairingRevision, observeOnly: true, signal }
      )
    )
    if (!result.success) {
      throw new RemoteRuntimeClientError(
        'invalid_runtime_response',
        `Could not verify bot creation on ${server.name} because its ${method} response was invalid.`
      )
    }
    return result.data
  }
  const status = await read('status.get', OfferDestinationStatus)
  if (
    !status.capabilities?.includes(BOTS_CREATE_RUNTIME_CAPABILITY) ||
    (agent === THIRD_PARTY_CODEX &&
      !status.capabilities.includes(AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY))
  ) {
    throw new RemoteRuntimeClientError(
      'incompatible_runtime',
      `${server.name} does not support bot creation. Update Orca on that server and try again.`
    )
  }
  const installationId = status.hostDescriptor?.installationId
  if (!installationId) {
    throw new InvalidArgumentError(`Could not verify the identity of Orca on ${server.name}.`)
  }
  const choices = await read('bots.agentChoices', OfferDestinationAgents, { proposedName: name })
  if (!choices.offer) {
    throw new RemoteRuntimeClientError(
      'incompatible_runtime',
      `Update Orca on ${server.name} so it can check a remote bot offer.`
    )
  }
  if (!choices.offer.botsEnabled) {
    throw new InvalidArgumentError(`Bots are turned off on ${server.name}.`)
  }
  if (!choices.offer.nameTaken) {
    if (!choices.offer.accountReady) {
      throw new InvalidArgumentError(`Ask your owner to sign in to Orca on ${server.name} first.`)
    }
    if (!choices.agents.includes(agent) || choices.unavailable?.[agent]) {
      throw new InvalidArgumentError(
        `${server.name} cannot run ${tuiAgentDisplayName(agent) ?? agent}. Choose an agent available there with --agent.`
      )
    }
  }
  const current = await resolveOfferServer(runtime, selector)
  if (
    current.environmentId !== server.environmentId ||
    current.pairingRevision !== server.pairingRevision ||
    current.peerFingerprint !== server.peerFingerprint
  ) {
    throw new RemoteRuntimeClientError(
      'server_pairing_changed',
      `The pairing for ${server.name} changed while checking the offer. Check the saved server and try again.`
    )
  }
  return {
    destination: { version: 1, installationId, label: current.name },
    codexProviderChoices: choices.codexProviderChoices,
    nameTaken: choices.offer.nameTaken
  }
}
