import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { DEFAULT_INHERITED_ENV_VARS } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { BotToolServer } from '#shared/bot-tools'
import { mcpServerWorkspaceKeyOf } from '#shared/mcp-servers/mcp-servers'
import { overlayEnvironmentVariables } from '#shared/shell/launch/environment-overlay'
import type { BotToolEntry } from '../../bots/tools/bot-tool-entry-extras'
import { hasInlineHeaders } from '../../bots/tools/bot-tools-snapshot'
import { BotToolRelay, storedToolCredentialSource } from '../../bots/tool-relay/bot-tool-relay'
import { relayProcessUrl, relayToolUrl } from '../../bots/tool-relay/bot-tool-relay-grants'
import { fetchOverNodeHttp } from '../../bots/tool-relay/bot-tool-relay-loopback-fetch'
import { fetchRelayUpstream } from '../../bots/tool-relay/bot-tool-relay-upstream'
import { mcpHostListFolder } from '../mcp-host-list-folder'
import { enabledMcpEntriesForLaunch } from '../mcp-host-list-launch'
import { pluginMarkOf } from '../mcp-plugin-server-mark'
import type { McpCommandServer } from '../mcp-shared-process-servers'
import { prepareMcpCommandLaunch, SharedMcpProcesses } from '../shared-process/shared-mcp-processes'
import type { PluginMcpEndpoints, PluginMcpKey } from './isolated-plugin-mcp'

type Target = { server: BotToolServer; key?: PluginMcpKey; hostId?: unknown }
type Entries = ReadonlyMap<string, BotToolEntry>

const inherited = new Set([
  ...DEFAULT_INHERITED_ENV_VARS,
  'TMPDIR',
  'TMP',
  'TEMP',
  'PATHEXT',
  'COMSPEC'
])

function hostExecutable(command: string): boolean {
  return isAbsolute(command) || !/[\\/]/.test(command)
}

async function prepareChild(server: McpCommandServer, key: PluginMcpKey | undefined, cwd: string) {
  const launch = await prepareMcpCommandLaunch(server)
  const base = Object.fromEntries(
    Object.entries(launch.env).filter(
      ([name, value]) => inherited.has(name.toUpperCase()) && !value.startsWith('()')
    )
  )
  if (key && !key.isCurrent()) {
    throw new Error('Plugin no longer available')
  }
  const env = overlayEnvironmentVariables(
    base,
    { ...server.env, ...(key ? { [key.variable]: key.value } : {}) },
    process.platform
  )
  // Keep host launchers (e.g. npx) out of the checkout's package and executable search path.
  return { ...launch, cwd: key ? cwd : launch.cwd, env }
}

function pluginName(key: PluginMcpKey, entries: Entries): string | undefined {
  const marked = [...entries.values()].filter(({ extras }) => {
    const mark = pluginMarkOf(extras)
    return mark?.key === key.pluginKey && mark.server === key.server.name
  })
  const server = marked.length === 1 ? marked[0].server : undefined
  // A copied plugin mark cannot redirect a key to a different executable, environment or URL.
  return server &&
    key.isCurrent() &&
    isDeepStrictEqual(server, { ...key.server, name: server.name })
    ? server.name
    : undefined
}

function stillEnabled({ server, key, hostId }: Target, entries: Entries): boolean {
  if (key) {
    return pluginName(key, entries) === server.name
  }
  const entry = entries.get(server.name)
  return (
    !!entry &&
    !Object.hasOwn(entry.extras, 'plugin') &&
    entry.extras.id === hostId &&
    isDeepStrictEqual(entry.server, server)
  )
}

function launchTargets(keys: readonly PluginMcpKey[], entries: Entries): Map<string, Target> {
  const targets = new Map<string, Target>()
  for (const key of keys) {
    const name = pluginName(key, entries)
    if (name && ('url' in key.server || hostExecutable(key.server.command))) {
      targets.set(randomUUID(), { server: { ...key.server, name }, key })
    }
  }
  for (const { server, extras } of entries.values()) {
    // Never fall back to an unkeyed launch for a marked entry or a stripped plugin declaration.
    if (
      Object.hasOwn(extras, 'plugin') ||
      keys.some((key) => isDeepStrictEqual(key.server, server)) ||
      hasInlineHeaders(server) ||
      ('command' in server && !hostExecutable(server.command))
    ) {
      continue
    }
    targets.set(randomUUID(), { server, hostId: extras.id })
  }
  return targets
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
  const enabled = async () => {
    const entries = await enabledMcpEntriesForLaunch(agent, workspace, folder)
    return new Map(entries.map((entry) => [entry.server.name, entry]))
  }
  const targets = launchTargets(keys, await enabled())
  if (!targets.size) {
    return
  }

  const credentialIds = new Map<string, string>()
  for (const [id, { server }] of targets) {
    if ('url' in server && server.credential) {
      credentialIds.set(id, server.credential)
    }
  }
  const processes = new SharedMcpProcesses({
    privateLaunch: true,
    servers: async () => {
      const current = await enabled()
      const commands = new Map<string, McpCommandServer>()
      for (const [id, target] of targets) {
        if ('command' in target.server && stillEnabled(target, current)) {
          commands.set(id, target.server)
        }
      }
      return commands
    },
    prepare: async (server) => {
      const target = [...targets.values()].find((candidate) => candidate.server === server)
      if (!target) {
        throw new Error('MCP server no longer available')
      }
      return prepareChild(server, target.key, cwd)
    }
  })
  // Plugin keys in loopback paths must never traverse an HTTP proxy.
  const pluginUrls = new Set<string>()
  const relay = new BotToolRelay(
    (url, init) =>
      pluginUrls.has(url) ? fetchOverNodeHttp(url, init) : fetchRelayUpstream(url, init),
    async (request) => {
      const target = targets.get(request.credentialId)
      if (!target || !('url' in target.server) || !stillEnabled(target, await enabled())) {
        return { kind: 'missing' }
      }
      const { key, server } = target
      if (server.credential) {
        const answer = await storedToolCredentialSource({
          ...request,
          credentialId: server.credential
        })
        return answer.kind === 'ready' && answer.url !== server.url ? { kind: 'missing' } : answer
      }
      const url = key ? server.url.replace(`\${${key.variable}}`, key.value) : server.url
      if (key) {
        pluginUrls.add(url)
      }
      return { kind: 'ready', url, headers: {}, session: request.credentialId }
    },
    () => processes,
    credentialIds
  )
  const close = () => {
    targets.clear()
    credentialIds.clear()
    pluginUrls.clear()
    relay.close()
  }
  try {
    const { token, origin } = await relay.grant(randomUUID(), { host: folder })
    const servers = [...targets].map(([id, { server }]) => ({
      name: server.name,
      url: 'url' in server ? relayToolUrl(origin, 'host', id) : relayProcessUrl(origin, id)
    }))
    return { endpoints: { servers, token }, close }
  } catch (error) {
    close()
    throw error
  }
}
