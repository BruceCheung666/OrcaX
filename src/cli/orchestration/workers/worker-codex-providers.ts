import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import {
  WorkerCodexProvidersResult,
  workerCodexMessages
} from '../../../shared/orchestration/workers/worker-codex-providers'
import type { RuntimeStatus } from '../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { resolveCliCodexProvider } from '../../agents/codex-provider'
import { getPresentNonBlankStringFlag } from '../../arguments/flags'
import type { CommandHandler } from '../../dispatch/dispatch'
import { printResult } from '../../output/command-result-output'
import type { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'

async function checkProviderSupport(client: RuntimeClient, capabilities?: readonly string[]) {
  const supported =
    capabilities ?? (await client.call<RuntimeStatus>('status.get')).result.capabilities
  if (!supported?.includes(AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY)) {
    throw new RuntimeClientError('incompatible_runtime', workerCodexMessages.unsupported)
  }
  return supported
}

async function readWorkerProviders(client: RuntimeClient, on?: string, selector?: string) {
  const response = await client.call<unknown>('orchestration.workerCodexProviders', {
    on,
    selector
  })
  const parsed = WorkerCodexProvidersResult.safeParse(response.result)
  if (!parsed.success) {
    throw new RuntimeClientError('incompatible_runtime', workerCodexMessages.unverified)
  }
  return { ...response, result: parsed.data }
}

export const listWorkerCodexProviders: CommandHandler = async ({ client, flags, json }) => {
  const on = getPresentNonBlankStringFlag(flags, 'on')
  await checkProviderSupport(client)
  const response = await readWorkerProviders(client, on)
  printResult(response, json, ({ providers }) =>
    providers.length
      ? providers
          .map(
            (p) =>
              `${p.id}\t${p.name}\t${p.model}${p.default ? ` (${workerCodexMessages.defaultLabel})` : ''}`
          )
          .join('\n')
      : workerCodexMessages.missing
  )
}

export async function resolveWorkerProviderId(
  client: RuntimeClient,
  args: {
    agent?: string
    terminal?: string
    selector?: string
    on?: string
    retryOf?: string
    capabilities?: readonly string[]
  }
) {
  const { agent, terminal, selector, on, retryOf } = args
  if (selector !== undefined && (agent !== THIRD_PARTY_CODEX || terminal)) {
    throw new RuntimeClientError('invalid_argument', workerCodexMessages.invalidAgent)
  }
  if (agent !== THIRD_PARTY_CODEX) {
    return undefined
  }
  const capabilities = await checkProviderSupport(client, args.capabilities)
  // The original Dispatch lives on its worker's host. Its provider outranks today's default.
  if (retryOf && selector === undefined) {
    return undefined
  }
  if (!on) {
    return resolveCliCodexProvider(client, agent, selector, capabilities)
  }
  const { result } = await readWorkerProviders(client, on, selector)
  if (
    !result.codexProviderId ||
    !result.providers.some((row) => row.id === result.codexProviderId)
  ) {
    throw new RuntimeClientError('agent_unconfigured', workerCodexMessages.missing)
  }
  return result.codexProviderId
}
