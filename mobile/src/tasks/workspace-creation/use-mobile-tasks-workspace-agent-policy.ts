import { useEffect, useState } from 'react'
import { isTuiAgent } from '../../../../src/shared/agent-launch/catalog/tui-agent-config'
import { supportsCodexProviders } from '../../agents/mobile-codex-providers'
import { readNewWorktreeRuntimeCapabilities } from '../../new-workspace/creation/worktree-create-capability'
import { requestServerAgentPolicy } from '../../session/agent-launch/mobile-new-tab-settings-operations'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import type { RepoSummary } from '../mobile-tasks-provider-detail-types'
import type { RuntimeTaskSettings } from '../mobile-tasks-view-state-types'
import { taskRepoClient, taskRepoServer } from '../repositories/task-repo-host-routing'

export function taskProviderHostKey(hostId: string, repo: RepoSummary) {
  return JSON.stringify([hostId, taskRepoServer(repo), repo.connectionId])
}

export async function readTaskServerPolicy(client: RpcClient): Promise<RuntimeTaskSettings> {
  const policy = (await requestServerAgentPolicy(client))()
  if (!policy || policy.unavailable) {
    return {}
  }
  return { ...policy, disabledTuiAgents: policy.disabledTuiAgents?.filter(isTuiAgent) }
}

export function useMobileTasksWorkspaceAgentPolicy(
  client: RpcClient | null,
  repo: RepoSummary | null,
  desktopSettings: RuntimeTaskSettings,
  desktopCapabilities: readonly string[] | null | undefined
): { settings: RuntimeTaskSettings; supportsProviders: boolean; pending: boolean } {
  const server = client && repo && taskRepoServer(repo) ? taskRepoClient(client, repo) : null
  const [loaded, setLoaded] = useState<{
    client: RpcClient
    settings: RuntimeTaskSettings
    supportsProviders: boolean
  } | null>(null)
  useEffect(() => {
    setLoaded(null)
    if (!server) {
      return
    }
    let stale = false
    void Promise.all([readTaskServerPolicy(server), readNewWorktreeRuntimeCapabilities(server)])
      .then(([settings, capabilities]) => {
        if (!stale) {
          setLoaded({
            client: server,
            settings,
            supportsProviders:
              !!capabilities?.agentLaunch &&
              capabilities.agentLaunch.supportsCodexProviders === true
          })
        }
      })
      .catch(() => {
        if (!stale) {
          setLoaded({ client: server, settings: {}, supportsProviders: false })
        }
      })
    return () => {
      stale = true
    }
  }, [server])
  if (!server && !taskRepoServer(repo ?? undefined)) {
    return {
      settings: desktopSettings,
      supportsProviders: supportsCodexProviders(desktopCapabilities),
      pending: false
    }
  }
  return loaded?.client === server
    ? { ...loaded, pending: false }
    : { settings: {}, supportsProviders: false, pending: true }
}
