import { getAppEnvironment } from '#shared/app-lifecycle/app-environment'
import type { BotToolServer } from '#shared/bot-tools'
import { pluginMcpServerTool } from '#shared/plugins/contributions/plugin-mcp-server-contribution'
import type { ValidDiscoveredPlugin } from '../../plugins/discovery/plugin-discovery'

export type PluginMcpKey = {
  pluginKey: string
  server: BotToolServer
  variable: string
  value: string
  isCurrent: () => boolean
}

export type PluginMcpEndpoints = {
  servers: { name: string; url: string }[]
  token: string
}

const active = new Map<string, IsolatedPluginMcp>()
let watchingQuit = false

export function forgetIsolatedPluginMcp(ptyId: string): void {
  active.get(ptyId)?.dispose()
  active.delete(ptyId)
}

// Existing plugins return <SERVER>_MCP_KEY from agent.launch.before. Match the approved
// declaration before host-list renaming. A URL must opt in with that exact final path segment.
function acceptsKey(server: BotToolServer, variable: string): boolean {
  if (variable !== `${server.name.toUpperCase().replaceAll('-', '_')}_MCP_KEY`) {
    return false
  }
  if (!('url' in server)) {
    return true
  }
  const marker = `/\${${variable}}`
  return (
    server.url.endsWith(marker) &&
    /^http:\/\/(?:127\.0\.0\.1|\[::1\])(?::[0-9]+)?(?:\/[^?#$\\]*)?$/.test(
      server.url.slice(0, -marker.length)
    )
  )
}

/** The provider's private host-list relay, with any plugin keys captured only for this spawn. */
export class IsolatedPluginMcp {
  #keys: PluginMcpKey[] | undefined = []
  #close?: () => void
  #attempt = 0

  constructor(
    private readonly agent: string,
    private readonly worktreeId: string | undefined
  ) {}

  capture(
    plugin: ValidDiscoveredPlugin,
    env: Record<string, string>,
    isCurrent: () => boolean
  ): boolean {
    if (!this.#keys) {
      return false
    }
    const servers = plugin.manifest.contributes.mcpServers.map(pluginMcpServerTool)
    for (const [variable, value] of Object.entries(env)) {
      const matches = servers.filter((server) => acceptsKey(server, variable))
      if (matches.length !== 1 || !/^[A-Za-z0-9_-]{1,4096}$/.test(value)) {
        return false
      }
      this.#keys.push({
        pluginKey: plugin.pluginKey,
        server: matches[0],
        variable,
        value,
        isCurrent
      })
    }
    return true
  }

  async prepare(
    agent: string,
    worktreeId: string | undefined,
    cwd: string
  ): Promise<PluginMcpEndpoints | undefined> {
    const keys = this.#keys
    if (!keys) {
      return
    }
    // A provider retry must retire the first attempt before issuing a new bearer.
    const attempt = ++this.#attempt
    this.#close?.()
    this.#close = undefined
    if (agent !== this.agent || worktreeId !== this.worktreeId) {
      return
    }
    try {
      const { openPluginMcpRelay } = await import('./plugin-mcp-relay')
      const relay = await openPluginMcpRelay(keys, agent, worktreeId, cwd)
      // Cancellation or a retry may have won while the host list or listener was opening.
      if (attempt !== this.#attempt) {
        relay?.close()
        return
      }
      this.#close = relay?.close
      return relay?.endpoints
    } catch {
      // Like other terminal MCP lists, a broken list must not prevent a launch. Never log a URL.
      console.warn('[mcp-servers] could not prepare private MCP servers for this launch')
      return undefined
    }
  }

  /** Transfer ownership only after a fresh PTY has committed. */
  commit(ptyId: string): void {
    forgetIsolatedPluginMcp(ptyId)
    if (!this.#close) {
      this.dispose()
      return
    }
    if (!watchingQuit) {
      getAppEnvironment().onWillQuit(() => {
        for (const id of active.keys()) {
          forgetIsolatedPluginMcp(id)
        }
        watchingQuit = false
      })
      watchingQuit = true
    }
    // The relay retains just the enabled targets. No launch can reuse the hook response.
    this.#keys = undefined
    active.set(ptyId, this)
  }

  dispose(): void {
    this.#attempt++
    this.#close?.()
    this.#close = undefined
    this.#keys = undefined
  }
}
