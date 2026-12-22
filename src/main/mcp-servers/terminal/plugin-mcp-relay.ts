import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { DEFAULT_INHERITED_ENV_VARS } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mcpServerWorkspaceKeyOf } from '../../../shared/mcp-servers/mcp-servers'
import { overlayEnvironmentVariables } from '../../../shared/shell/launch/environment-overlay'
import { BotToolRelay } from '../../bots/tool-relay/bot-tool-relay'
import { relayProcessUrl, relayToolUrl } from '../../bots/tool-relay/bot-tool-relay-grants'
import { fetchOverNodeHttp } from '../../bots/tool-relay/bot-tool-relay-loopback-fetch'
import { mcpHostListFolder } from '../mcp-host-list-folder'
import { enabledMcpEntriesForLaunch } from '../mcp-host-list-launch'
import { pluginMarkOf } from '../mcp-plugin-server-mark'
import type { McpCommandServer } from '../mcp-shared-process-servers'
import { prepareMcpCommandLaunch, SharedMcpProcesses } from '../shared-process/shared-mcp-processes'
import type { PluginMcpEndpoints, PluginMcpKey } from './isolated-plugin-mcp'

type Target = { key: PluginMcpKey; name: string; id: string }

const inherited = new Set([
  ...DEFAULT_INHERITED_ENV_VARS,
  'TMPDIR',
  'TMP',
  'TEMP',
  'PATHEXT',
  'COMSPEC'
])

// Resolve executables on the host, never relative to the checkout. Start the MCP child in
// the workspace with a minimal stdio environment and only its own launch credential.
async function prepareChild(server: McpCommandServer, key: PluginMcpKey, cwd: string) {
  if (!isAbsolute(server.command) && /[\\/]/.test(server.command)) {
    throw new Error('A private plugin server needs a host executable')
  }
  const launch = await prepareMcpCommandLaunch(server)
  const base = Object.fromEntries(
    Object.entries(launch.env).filter(
      ([name, value]) => inherited.has(name.toUpperCase()) && !value.startsWith('()')
    )
  )
  if (!key.isCurrent()) {
    throw new Error('Plugin no longer available')
  }
  const env = overlayEnvironmentVariables(
    base,
    { ...server.env, [key.variable]: key.value },
    process.platform
  )
  return { ...launch, cwd, env }
}

/** A separate listener, grant table and process pool per launch. No general MCP connection
 *  or other session can redeem this grant, even if it knows the same host-list server id. */
export async function openPluginMcpRelay(
  keys: readonly PluginMcpKey[],
  agent: string,
  worktreeId: string | undefined,
  cwd: string,
  folder = mcpHostListFolder()
): Promise<{ endpoints: PluginMcpEndpoints; close: () => void } | undefined> {
  const workspace = { key: worktreeId ? mcpServerWorkspaceKeyOf(worktreeId) : null }
  const enabled = () => enabledMcpEntriesForLaunch(agent, workspace, folder)
  const match = (key: PluginMcpKey, entries: Awaited<ReturnType<typeof enabled>>) => {
    const marked = entries.filter(({ extras }) => {
      const mark = pluginMarkOf(extras)
      return mark?.key === key.pluginKey && mark.server === key.server.name
    })
    const server = marked.length === 1 ? marked[0].server : undefined
    // The list is editable. A copied plugin mark cannot redirect a key to a different
    // executable, environment or URL. Execute only the approved manifest definition.
    return server &&
      key.isCurrent() &&
      isDeepStrictEqual(server, { ...key.server, name: server.name })
      ? server.name
      : undefined
  }
  const entries = await enabled()
  const targets: Target[] = []
  for (const key of keys) {
    const name = match(key, entries)
    if (name) {
      targets.push({ key, name, id: randomUUID() })
    }
  }
  if (!targets.length) {
    return
  }

  const processes = new SharedMcpProcesses({
    privateLaunch: true,
    servers: async () => {
      const current = await enabled()
      const commands = new Map<string, McpCommandServer>()
      for (const { key, id, name } of targets) {
        if ('command' in key.server && match(key, current) === name) {
          commands.set(id, key.server)
        }
      }
      return commands
    },
    prepare: async (server) => {
      const target = targets.find(({ key }) => key.server === server)
      if (!target) {
        throw new Error('Plugin server no longer available')
      }
      return prepareChild(server, target.key, cwd)
    }
  })
  const relay = new BotToolRelay(
    fetchOverNodeHttp,
    async ({ credentialId }) => {
      const target = targets.find(({ id }) => id === credentialId)
      if (
        !target ||
        !('url' in target.key.server) ||
        match(target.key, await enabled()) !== target.name
      ) {
        return { kind: 'missing' }
      }
      const { server, variable, value } = target.key
      const url = server.url.replace(`\${${variable}}`, value)
      return { kind: 'ready', url, headers: {}, session: credentialId }
    },
    () => processes
  )
  const close = () => {
    targets.length = 0
    relay.close()
  }
  try {
    const { token, origin } = await relay.grant(randomUUID(), { host: folder })
    const servers = targets.map(({ name, id, key }) => ({
      name,
      url: 'url' in key.server ? relayToolUrl(origin, 'host', id) : relayProcessUrl(origin, id)
    }))
    return { endpoints: { servers, token }, close }
  } catch (error) {
    close()
    throw error
  }
}
