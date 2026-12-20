import { pinnedCodexProviderId } from '../../../shared/agent-launch/startup/codex-provider-destination'
import { CodexProviderTerminalError } from '../../../shared/agent-launch/startup/codex-provider-terminal-errors'
import type { AiVaultPrepareSessionResumeArgs } from '../../../shared/ai-vault/resume/ai-vault-resume-preparation'
import { resolveCodexProviderTranscript } from '../../native-chat/transcript-discovery/codex-provider-transcript'
import { historyCodexProviders } from './ai-vault-session-sources-registry'
import { readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  codexProviderBaseUrl,
  isCodexProviderId,
  resolveCodexProvider
} from '../../../shared/agent-accounts/codex/codex-providers'
import { mapWithConcurrency } from '../../../shared/concurrency/map-with-concurrency'
import {
  codexProviderHome,
  providerEntry,
  readProviderFile
} from '../../codex/providers/codex-provider-paths'

async function historyBindingDirectory(): Promise<string | null> {
  const root = dirname(codexProviderHome('history'))
  const bindings = join(root, '.private')
  for (const directory of [dirname(dirname(root)), dirname(root), root, bindings]) {
    if (!(await providerEntry(directory))?.isDirectory()) {
      return null
    }
  }
  return bindings
}

async function historyBindingEndpoint(bindings: string, id: string): Promise<string | null> {
  const marker = await readProviderFile(join(bindings, `${id}.binding`), 4096)
  const binding = marker && JSON.parse(marker.toString('utf8'))
  if (binding?.id !== id || typeof binding.baseUrl !== 'string') {
    return null
  }
  const baseUrl = codexProviderBaseUrl(binding.baseUrl)
  return baseUrl === binding.baseUrl ? baseUrl : null
}

/** A binding outlives its settings entry. Only the owning host reads these markers. */
export async function codexProviderSessionsDirs(): Promise<string[]> {
  const bindings = await historyBindingDirectory()
  if (!bindings) {
    return []
  }
  const entries = await readdir(bindings, { withFileTypes: true })
  const ids = entries.flatMap((entry) => {
    const id = entry.name.slice(0, -'.binding'.length)
    return entry.isFile() && entry.name.endsWith('.binding') && isCodexProviderId(id) ? [id] : []
  })
  const dirs = await mapWithConcurrency(ids.sort(), 4, async (id) => {
    try {
      if (!(await historyBindingEndpoint(bindings, id))) {
        return []
      }
      const home = codexProviderHome(id)
      const sessions = join(home, 'sessions')
      return (await providerEntry(home))?.isDirectory() &&
        (await providerEntry(sessions))?.isDirectory()
        ? [sessions]
        : []
    } catch {
      return []
    }
  })
  return dirs.flat()
}

export async function assertCodexHistoryResume(
  args: AiVaultPrepareSessionResumeArgs
): Promise<void> {
  const codexProviderId = pinnedCodexProviderId(args.agent, args.codexProviderId)
  if (!codexProviderId) {
    return
  }
  const provider = resolveCodexProvider(
    { codexProviders: historyCodexProviders() },
    codexProviderId
  )
  const bindings = await historyBindingDirectory()
  if (
    !provider ||
    !bindings ||
    (await historyBindingEndpoint(bindings, codexProviderId).catch(() => null)) !==
      codexProviderBaseUrl(provider.baseUrl)
  ) {
    throw new CodexProviderTerminalError('missingBinding')
  }
  if (
    args.codexHome !== null ||
    !args.sessionId ||
    !args.filePath ||
    !(await resolveCodexProviderTranscript(args.sessionId, {
      codexProviderId,
      filePath: args.filePath,
      includeCompressedCodex: true
    }))
  ) {
    throw new CodexProviderTerminalError('resumeDenied')
  }
}
