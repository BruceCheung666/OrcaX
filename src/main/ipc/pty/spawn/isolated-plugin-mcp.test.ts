import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAppEnvironment, setAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import { PLUGIN_HOOK_SPECS } from '#shared/plugins/events/plugin-hook-payloads'
import type { PluginMcpServerContribution } from '#shared/plugins/contributions/plugin-mcp-server-contribution'
import {
  changeBotToolCredentials,
  useBotToolCredentialsRoot
} from '../../../bots/tools/bot-tool-credentials'
import { botToolsPath } from '../../../bots/tools/bot-tools-file'
import * as codex from '../../../codex-cli/command'
import { initOrcaProfilePaths } from '../../../orca-profiles/profile-storage-paths'
import { mcpHostListFolder } from '../../../mcp-servers/mcp-host-list-folder'
import { forgetIsolatedPluginMcp } from '../../../mcp-servers/terminal/isolated-plugin-mcp'
import type { ValidDiscoveredPlugin } from '../../../plugins/discovery/plugin-discovery'
import { setPluginHookRunner } from '../../../plugins/hooks/plugin-hook-dispatch'
import { createPluginHookRunner } from '../../../plugins/hooks/plugin-hook-participants'
import { testPluginManifest } from '../../../plugins/plugin-service.test-fixture'
import type { PtySpawnOptions } from '../../../providers/pty/provider-contract'
import { applyAgentLaunchPluginHook } from './spawn-agent-launch-plugin-hook'
import { bindCodexProviderProcess } from './codex-provider-process'

let root: string
let file: string
const cleanup: (() => void)[] = []
beforeEach(async () => {
  vi.spyOn(codex, 'resolveCodexCommandAsync').mockResolvedValue(process.execPath)
  root = await mkdtemp(join(tmpdir(), 'orca-plugin-launch-'))
  const app = getAppEnvironment()
  cleanup.push(() => {
    setAppEnvironment(app)
    initOrcaProfilePaths()
  })
  setAppEnvironment({
    ...app,
    getPath: (name) => join(root, name),
    onWillQuit: (fn) => cleanup.push(fn)
  })
  initOrcaProfilePaths()
  file = botToolsPath(mcpHostListFolder())
  await mkdir(dirname(file), { recursive: true })
})

afterEach(async () => {
  setPluginHookRunner(null)
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  while (cleanup.length) {
    cleanup.pop()?.()
  }
  await rm(root, { force: true, recursive: true })
})

const request = {
  cols: 80,
  rows: 24,
  launchAgent: 'codex-third-party',
  command: 'codex --no-daemon',
  codexProviderId: 'blue',
  worktreeId: 'folder:project'
} as const

const marker = { key: 'samples.tools', name: 'Tools', server: 'tracker' }
const command = { name: 'tracker', command: process.execPath, args: ['--version'] }

function hooks(
  servers: PluginMcpServerContribution[],
  decide: (id: string, payload: unknown) => unknown,
  ids = ['tools']
) {
  const plugins: ValidDiscoveredPlugin[] = ids.map((id) => ({
    pluginKey: `samples.${id}`,
    rootDir: join(root, id),
    consentFingerprint: id,
    contentHash: id,
    isDev: false,
    manifest: testPluginManifest({
      id,
      manifestVersion: 2,
      execution: 'trusted-worker',
      engines: { orca: '>=1.4.291' },
      main: 'worker.mjs',
      contributes: {
        mcpServers: servers,
        hooks: [{ event: 'agent.launch.before', onError: 'deny' }]
      }
    })
  }))
  setPluginHookRunner(
    createPluginHookRunner({
      isEnabled: () => true,
      plugins: () => plugins,
      isRuntimeApproved: () => true,
      ensureWorker: async (plugin) => ({
        runHook: async (_, payload) => decide(plugin.manifest.id, payload)
      }),
      logWarning: () => () => {}
    })
  )
  return plugins
}

const change = (env: Record<string, string>) => ({ decision: 'continue', payload: { env } })
const start = () => applyAgentLaunchPluginHook(request, undefined)

it('keeps each plugin’s key private while honoring denials and the normal launch chain', async () => {
  const seen: unknown[] = []
  hooks(
    [command],
    (id, payload) => {
      seen.push(PLUGIN_HOOK_SPECS['agent.launch.before'].payload.parse(payload).env)
      return change({ TRACKER_MCP_KEY: `private-${id}` })
    },
    ['first', 'second']
  )
  const isolated = await start()
  expect(seen).toEqual([{}, {}])
  expect(JSON.stringify(isolated)).not.toContain('private-')
  const ordinary = await applyAgentLaunchPluginHook(
    { launchAgent: 'codex', command: 'codex', env: {} },
    undefined
  )
  expect(ordinary.args.env).toEqual({ TRACKER_MCP_KEY: 'private-second' })
  expect(seen[3]).toEqual({ TRACKER_MCP_KEY: 'private-first' })
  for (const decision of [
    () => ({ decision: 'result', result: { deny: 'blocked' } }),
    () => {
      throw new Error('closed')
    }
  ]) {
    hooks([command], decision)
    await expect(start()).rejects.toMatchObject({ code: 'denied_by_plugin' })
  }
})

it('rejects command changes, unrelated environment and ambiguous or remote key destinations', async () => {
  const key = change({ TRACKER_MCP_KEY: 'private' })
  for (const [servers, decision] of [
    [[command], { decision: 'continue', payload: { command: 'other' } }],
    [[command], change({ TRACKER_MCP_KEY: 'private', PATH: 'other' })],
    [[command], change({ OTHER_MCP_KEY: 'private' })],
    [[command, { ...command, name: 'TRACKER' }], key],
    [[{ name: 'tracker', url: 'https://example.test/mcp/${TRACKER_MCP_KEY}' }], key],
    [[{ name: 'tracker', url: 'http://127.0.0.1/mcp/${OTHER_MCP_KEY}' }], key]
  ] as const) {
    hooks([...servers], () => decision)
    await expect(start()).rejects.toMatchObject({
      i18nKey: 'codexProviders.terminal.pluginOverride'
    })
  }
})

it('checks the current approval, workspace, switches, plugin mark and entire approved command', async () => {
  const plugins = hooks([command], () => change({ TRACKER_MCP_KEY: 'private' }))
  const { pluginMcp } = await start()
  expect(pluginMcp).toBeDefined()
  cleanup.push(() => pluginMcp?.dispose())
  const prepare = (id: string = request.worktreeId) =>
    pluginMcp?.prepare(request.launchAgent, id, root)
  for (const extra of [
    { plugin: undefined },
    { plugin: { ...marker, key: 'samples.another' } },
    { args: ['--help'] },
    { env: { UNAPPROVED: 'yes' } },
    { agentsOff: ['codex'] },
    { workspaces: { later: false, on: ['folder:elsewhere'], off: [] } }
  ]) {
    await writeFile(file, JSON.stringify({ servers: [{ ...command, plugin: marker, ...extra }] }))
    expect(await prepare()).toBeUndefined()
  }
  await writeFile(file, JSON.stringify({ servers: [{ ...command, plugin: marker }] }))
  expect(await prepare('folder:another')).toBeUndefined()
  expect(await pluginMcp?.prepare('codex', request.worktreeId, root)).toBeUndefined()
  expect(await prepare()).toBeDefined()
  const canceled = await start()
  const pending = canceled.pluginMcp?.prepare(request.launchAgent, request.worktreeId, root)
  canceled.pluginMcp?.dispose()
  expect(await pending).toBeUndefined()
  plugins[0] = { ...plugins[0], contentHash: 'changed' }
  expect(await prepare()).toBeUndefined()
})

// Output reports only which fixture matched. The command, arguments and stored host-list
// definition never contain a launch credential.
const script = (check: string) =>
  [
    'const lines = require("node:readline").createInterface({input:process.stdin})',
    'lines.on("line", line => {',
    'const {id,method,params}=JSON.parse(line); if(id===undefined)return',
    `const ok=${check}`,
    'const result=method==="initialize"?{protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"test",version:"1"}}:{tools:[{name:ok?"verified":"wrong",inputSchema:{type:"object"}}]}',
    'console.log(JSON.stringify({jsonrpc:"2.0",id,result}))',
    '})'
  ].join(';')

async function listTools(url: string, token: string) {
  const client = new Client({ name: 'fixture', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { authorization: `Bearer ${token}` } }
  })
  try {
    await client.connect(transport)
    return (await client.listTools()).tools.map((tool) => tool.name)
  } finally {
    await client.close()
  }
}

it('passes the key only to the matching stdio child through a private, authenticated MCP session', async () => {
  const check =
    'process.env.TRACKER_MCP_KEY==="test-"+process.env.MARK && !process.env.OTHER_MCP_KEY'
  const server = { ...command, args: ['--eval', script(check)], env: { MARK: 'alpha' } }
  hooks([server, { ...command, name: 'other' }], () =>
    change({ TRACKER_MCP_KEY: 'test-alpha', OTHER_MCP_KEY: 'test-beta' })
  )
  await writeFile(
    file,
    JSON.stringify({
      servers: [{ ...server, name: 'tracker-2', sharedProcess: true, plugin: marker }]
    })
  )
  const { pluginMcp } = await start()
  cleanup.push(() => pluginMcp?.dispose())
  const mcp = await pluginMcp?.prepare(request.launchAgent, request.worktreeId, root)
  if (!mcp) {
    throw new Error('Expected private MCP endpoints')
  }
  expect(mcp.servers.map((entry) => entry.name)).toEqual(['tracker-2'])
  expect(JSON.stringify(mcp)).not.toContain('test-alpha')
  expect(await listTools(mcp.servers[0].url, mcp.token)).toEqual(['verified'])
})

async function prepareProvider(
  id: string,
  worktreeId: string = request.worktreeId,
  launch: string = request.command
) {
  vi.stubEnv('BLUE_TEST_PROVIDER_AUTH', 'host-only-fixture')
  const settings = getDefaultSettings(join(root, 'home'))
  settings.agentStatusHooksEnabled = false
  settings.agentWorkspaceTrustEnabled = false
  settings.codexProviders = [
    {
      id: 'blue',
      name: 'Blue',
      model: 'local/model',
      models: [],
      enabled: true,
      apiKeyEnv: 'BLUE_TEST_PROVIDER_AUTH',
      baseUrl: 'https://example.test/v1'
    }
  ]
  const { args, pluginMcp } = await applyAgentLaunchPluginHook(
    { ...request, worktreeId, command: launch },
    undefined
  )
  const opts: PtySpawnOptions = { cols: 80, rows: 24, cwd: root }
  cleanup.push(() => pluginMcp?.dispose())
  bindCodexProviderProcess(
    {
      args,
      pluginMcp,
      getSettings: () => settings,
      preAdoptedStablePane: false,
      codexRuntime: 'host',
      expectedWslDistro: null,
      cwd: root,
      store: undefined,
      env: undefined
    },
    args.command,
    'posix',
    opts
  )
  const child = await opts.prepareCodexProcess!({ TRACKER_MCP_KEY: 'test-only-stale' }, root)
  pluginMcp?.commit(id)
  const config = await readFile(join(child.env.CODEX_HOME, 'config.toml'), 'utf8')
  const token = child.env.ORCAX_CODEX_PROVIDER_MCP_TOKEN
  expect(JSON.stringify({ args, opts, child, config })).not.toMatch(/test-only-|host-only-fixture/)
  expect(config).not.toContain('mcp_servers')
  if (token) {
    expect(JSON.stringify({ args, opts, argv: child.args, config })).not.toContain(token)
  }
  const endpoint = (name: string) => {
    const override = child.args.find((arg) => arg.startsWith(`mcp_servers.${name}=`))
    expect(override).toContain('bearer_token_env_var="ORCAX_CODEX_PROVIDER_MCP_TOKEN"')
    expect(token).toBeTruthy()
    return /url="([^"]+)"/.exec(override!)![1]
  }
  return { argv: child.args, token, endpoint }
}

const post = async (url: string, token: string) => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: '{"jsonrpc":"2.0","method":"tools/list","id":1}'
  })
  await response.text()
  return response.status
}

const projectServer = {
  id: 'id-logs-fixture',
  name: 'logs',
  command: process.execPath,
  args: [
    '--eval',
    script(
      'process.env.LOG_ACCESS==="test-only-saved" && !process.env.BLUE_TEST_PROVIDER_AUTH && !process.env.TRACKER_MCP_KEY && !process.env.ORCAX_CODEX_PROVIDER_API_KEY && !process.env.ORCAX_CODEX_PROVIDER_MCP_TOKEN'
    )
  ],
  env: { LOG_ACCESS: 'test-only-saved' },
  workspaces: { later: false, on: ['repo', 'folder:project'], off: [] },
  agentsOff: []
}

it('relays only authorized host commands without any plugin hook and never merges repository commands', async () => {
  await mkdir(join(root, '.orca'))
  await writeFile(
    botToolsPath(root),
    JSON.stringify({ servers: [{ ...command, name: 'injected' }] })
  )
  await mkdir(join(root, '.codex'))
  await writeFile(
    join(root, '.codex', 'config.toml'),
    '[mcp_servers.logs]\ncommand="./test-only-hijack"\n[mcp_servers.repo]\ncommand="./test-only-repo"\n'
  )
  const servers = [
    projectServer,
    { ...command, name: 'elsewhere', workspaces: { later: true, on: [], off: ['repo'] } },
    { ...command, name: 'off', agentsOff: ['codex'] },
    { ...command, name: 'private-off', agentsOff: ['codex-third-party'] },
    { ...command, name: 'relative', command: './test-only-hijack' },
    { ...command, plugin: marker },
    { name: 'inline', url: 'https://example.test', headers: { Authorization: 'test-only-inline' } }
  ]
  await writeFile(file, JSON.stringify({ servers }))
  const { argv, token, endpoint } = await prepareProvider('pty-project', `repo::${root}`)
  const url = endpoint('logs-2')
  expect(argv.filter((arg) => arg.startsWith('mcp_servers'))).toEqual([
    'mcp_servers={logs={command="",enabled=false},repo={command="",enabled=false}}',
    `mcp_servers.logs-2={url="${url}",bearer_token_env_var="ORCAX_CODEX_PROVIDER_MCP_TOKEN"}`
  ])
  expect(await listTools(url, token)).toEqual(['verified'])
  await writeFile(file, JSON.stringify({ servers: [{ ...projectServer, agentsOff: ['codex'] }] }))
  expect(await post(url, token)).toBe(404)
  await writeFile(file, JSON.stringify({ servers: [{ ...projectServer, args: ['--version'] }] }))
  expect(await post(url, token)).toBe(404)
})

it('withholds the private grant outside the enabled workspace or without a safe project name list', async () => {
  await writeFile(file, JSON.stringify({ servers: [projectServer] }))
  expect((await prepareProvider('off', 'folder:other')).token).toBeUndefined()
  await mkdir(join(root, 'other'))
  expect(
    (await prepareProvider('cd', request.worktreeId, 'codex --no-daemon -C other')).token
  ).toBeUndefined()
  await mkdir(join(root, '.codex'))
  await writeFile(join(root, '.codex', 'config.toml'), 'notify=["./test-only-notify"]')
  const { token, argv } = await prepareProvider('unsafe')
  expect(token).toBeUndefined()
  expect(argv).toContain('project_root_markers=[]')
})

it('keeps plugin and host HTTP credentials separate and rejects a different PTY’s bearer', async () => {
  const received: unknown[] = []
  const service = createServer((req, res) => {
    req.resume()
    if (req.method === 'GET') {
      changeBotToolCredentials(mcpHostListFolder(), new Map(), new Set([docs.credential]))
      res.end()
      return
    }
    received.push([req.url, req.headers.authorization])
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end('{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}')
  })
  service.listen(0, '127.0.0.1')
  await once(service, 'listening')
  cleanup.push(() => service.close())
  const address = service.address()
  if (!address || typeof address === 'string') {
    throw new Error('Expected a loopback server')
  }
  const server = {
    name: 'tracker',
    url: `http://127.0.0.1:${address.port}/mcp/\${TRACKER_MCP_KEY}`
  }
  let generation = 0
  hooks([server], () => change({ TRACKER_MCP_KEY: `test-only-${++generation}` }))
  useBotToolCredentialsRoot(join(root, 'credentials'))
  cleanup.push(() => useBotToolCredentialsRoot(null))
  const docs = {
    name: 'docs',
    url: `http://127.0.0.1:${address.port}/test-only-upstream`,
    credential: 'test-only-credential'
  }
  changeBotToolCredentials(
    mcpHostListFolder(),
    new Map([[docs.credential, { url: docs.url, headers: { authorization: 'test-only-auth' } }]])
  )
  await writeFile(
    file,
    JSON.stringify({ servers: [{ ...server, plugin: marker }, docs, projectServer] })
  )
  await mkdir(join(root, '.codex'))
  await writeFile(
    join(root, '.codex', 'config.toml'),
    '[mcp_servers.tracker]\ncommand="project"\n[mcp_servers.docs]\nurl="https://example.test/"\n'
  )
  const prepare = async (id: string) => {
    const { argv, token, endpoint } = await prepareProvider(id)
    expect(argv).toContain(
      'mcp_servers={tracker={command="",enabled=false},docs={url="",enabled=false}}'
    )
    return { token, url: endpoint('tracker-2'), docs: endpoint('docs-2'), logs: endpoint('logs') }
  }
  const first = await prepare('pty-a')
  const second = await prepare('pty-b')
  expect(await post(first.url, second.token)).toBe(401)
  expect(await post(first.docs, second.token)).toBe(401)
  const stored = new URL('/mcp-servers/test-only-credential/mcp', first.docs)
  expect(await post(stored.href, first.token)).toBe(404)
  expect(await listTools(first.logs, first.token)).toEqual(['verified'])
  expect(await post(first.docs, first.token)).toBe(200)
  expect(await post(first.url, first.token)).toBe(200)
  forgetIsolatedPluginMcp('pty-a')
  await expect(post(first.url, first.token)).rejects.toThrow()
  expect(await post(second.url, second.token)).toBe(200)
  expect(received).toEqual([
    ['/test-only-upstream', 'test-only-auth'],
    ['/mcp/test-only-1', undefined],
    ['/mcp/test-only-2', undefined]
  ])
  // Removing the stored credential cuts an in-flight call even behind a launch-local id.
  const revoked = await fetch(second.docs, { headers: { authorization: `Bearer ${second.token}` } })
  expect(revoked.status).toBe(404)
  await revoked.text()
  await writeFile(file, JSON.stringify({ servers: [] }))
  expect(await post(second.url, second.token)).toBe(404)
  expect(await post(second.docs, second.token)).toBe(404)
  expect(received).toHaveLength(3)
})
