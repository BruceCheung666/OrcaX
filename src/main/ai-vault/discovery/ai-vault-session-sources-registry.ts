import type { CodexProvidersSettings } from '../../../shared/agent-accounts/codex/codex-providers'
// Zero-dependency registry so runtime construction and lazy IPC registration can configure
// AI Vault session sources without eagerly importing scanner modules at startup.
export type AiVaultSessionSources = {
  getAdditionalCodexHomePaths?: () => readonly string[]
  getFolderWorkspacePathsById?: () => Readonly<Record<string, string>>
}

let sources: AiVaultSessionSources = {}
let readProviders: (() => CodexProvidersSettings) | undefined

export function historyCodexProviders() {
  return readProviders?.().codexProviders ?? []
}

export function configureAiVaultSessionSources(next: AiVaultSessionSources): void {
  sources = next
}

export function getAiVaultSessionSources(): AiVaultSessionSources {
  return sources
}

export function resetAiVaultSessionSourcesForTests(): void {
  sources = {}
  readProviders = undefined
}

export function folderWorkspacePathsFromList(
  workspaces: readonly { id: string; folderPath: string }[]
): Record<string, string> {
  const paths: Record<string, string> = {}
  for (const workspace of workspaces) {
    if (!workspace.folderPath) {
      continue
    }
    paths[workspace.id] = workspace.folderPath
    paths[`folder:${workspace.id}`] = workspace.folderPath
  }
  return paths
}

export function configureRuntimeAiVaultSessionSources(
  store: {
    getSettings?: () => CodexProvidersSettings
    getFolderWorkspaces?: () => readonly { id: string; folderPath: string }[]
  } | null,
  getAdditionalCodexHomePaths?: () => readonly string[]
): void {
  readProviders = store?.getSettings?.bind(store)
  const getFolderWorkspacePathsById = store?.getFolderWorkspaces
    ? () => folderWorkspacePathsFromList(store.getFolderWorkspaces?.() ?? [])
    : undefined
  if (getAdditionalCodexHomePaths || getFolderWorkspacePathsById) {
    configureAiVaultSessionSources({ getAdditionalCodexHomePaths, getFolderWorkspacePathsById })
  }
}
