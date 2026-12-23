import { freeBotToolName } from '../../../../shared/bot-tools'
import { CodexProviderTerminalError } from '../../../../shared/agent-launch/startup/codex-provider-terminal-errors'
import { delimiter, isAbsolute, resolve } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolveWindowsCmdShim } from '@orca/process-host/windows-cmd-shim-resolution'
import { parseCodexProviderCommand } from '../../../../shared/agent-launch/startup/codex-provider-command'
import { pinnedCodexProviderId } from '../../../../shared/agent-launch/startup/codex-provider-destination'
import {
  THIRD_PARTY_CODEX,
  bindAgentDestination
} from '../../../../shared/agent-launch/catalog/agent-destination'
import { isAgentStatusHooksEnabledForAgent } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import {
  shouldPreTrustAgentWorkspace,
  resolveAgentWorkspaceTrustOwner
} from '../../../../shared/agent-launch/permissions/agent-workspace-trust-decision'
import type { AgentStartupShell } from '../../../../shared/agent-launch/startup/tui-agent-startup-shell'
import { withCliRuntimeOnPathAsync } from '../../../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { readEnvironmentVariable } from '../../../../shared/shell/launch/environment-overlay'
import { assertTuiAgentLaunchEnabled } from '../../../agent-launch/disabled-agent-launch-refusal'
import { agentWorkspaceTrustDecisionForWorkspace } from '../../../agent-launch/trust/agent-workspace-trust-spawn'
import { resolveCodexProviderExecutable } from '../../../codex-cli/codex-provider-command'
import { resolveSafePtyDefaultCwd } from '../../../providers/working-directory/default-cwd'
import type { PtySpawnOptions } from '../../../providers/pty/provider-contract'
import type { PtySpawnLaunchOptionsInput } from './spawn-launch-options-input'

// Already excluded from Codex child shells by ORCAX_CODEX_PROVIDER_*.
const MCP_RELAY_TOKEN = 'ORCAX_CODEX_PROVIDER_MCP_TOKEN'

const EXECUTION_ENV =
  /^(?:PATH|NODE_OPTIONS|NODE_PATH|NODE_EXTRA_CA_CERTS|LD_.*|DYLD_.*|BASH_FUNC_.*|BASH_ENV|ENV|COMSPEC|PATHEXT|ORCA_SEQUENCED_.*)$/i

function trustedEnvironment(input: NodeJS.ProcessEnv, apiKeyEnv?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(input)) {
    if (!EXECUTION_ENV.test(key) && key.toUpperCase() !== apiKeyEnv?.toUpperCase()) {
      env[key] = value
    }
  }
  // Shebangs and Windows shims must resolve their interpreter on the execution host.
  env.PATH = readEnvironmentVariable(process.env, 'PATH')
    ?.split(delimiter)
    .filter(isAbsolute)
    .join(delimiter)
  if (process.platform === 'win32') {
    env.PATHEXT = process.env.PATHEXT
    env.ComSpec = process.env.ComSpec
  }
  if (apiKeyEnv) {
    env[apiKeyEnv] = readEnvironmentVariable(process.env, apiKeyEnv)
  }
  return env
}

/** The public spawn request carries only the pinned destination, never the prepared credential. */
export function bindCodexProviderProcess(
  input: Pick<
    PtySpawnLaunchOptionsInput,
    | 'args'
    | 'pluginMcp'
    | 'env'
    | 'getSettings'
    | 'preAdoptedStablePane'
    | 'codexRuntime'
    | 'expectedWslDistro'
    | 'cwd'
    | 'store'
  >,
  command: string | undefined,
  shell: AgentStartupShell,
  options: PtySpawnOptions
): void {
  const { args, getSettings } = input
  const id = pinnedCodexProviderId(
    args.launchAgent,
    args.codexProviderId,
    args.launchConfig?.codexProviderId
  )
  if (!id) {
    return
  }
  options.codexProviderId = id
  if (input.preAdoptedStablePane) {
    return
  }
  if (
    args.connectionId ||
    input.codexRuntime === 'wsl' ||
    input.expectedWslDistro ||
    args.commandDelivery === 'renderer' ||
    !command ||
    input.env?.ORCA_SEQUENCED_STARTUP_COMMAND
  ) {
    throw new CodexProviderTerminalError('directLaunchRequired')
  }
  const invocation = parseCodexProviderCommand(command, shell, args.resumeProviderSession?.id)
  options.cwd ||= resolveSafePtyDefaultCwd()
  const binding = () => {
    const settings = getSettings?.()
    assertTuiAgentLaunchEnabled(THIRD_PARTY_CODEX, settings?.disabledTuiAgents)
    bindAgentDestination(settings ?? {}, THIRD_PARTY_CODEX, id)
    return settings
  }
  binding()
  options.commandDelivery = 'provider'
  options.prepareCodexProcess = async (ambient, cwd) => {
    const workspace = invocation.workspace ? resolve(cwd, invocation.workspace) : cwd
    const settings = binding()
    const executable = await resolveCodexProviderExecutable(
      settings?.agentCmdOverrides?.[THIRD_PARTY_CODEX],
      { requestedProgram: invocation.program }
    )
    if (!executable) {
      throw new CodexProviderTerminalError('missingExecutable')
    }
    const { prepareCodexProviderLaunch, prepareCodexProviderIntegrations, CODEX_PROVIDER_KEY_ENV } =
      await import('../../../codex/providers/codex-provider-runtime')
    const apiKeyEnv = settings?.codexProviders?.find((provider) => provider.id === id)?.apiKeyEnv
    const base = trustedEnvironment(ambient, apiKeyEnv)
    const prepared = await prepareCodexProviderLaunch(
      settings ?? {},
      id,
      base,
      invocation.model,
      workspace
    )
    const trust = shouldPreTrustAgentWorkspace(
      settings?.agentWorkspaceTrustEnabled,
      agentWorkspaceTrustDecisionForWorkspace(resolveAgentWorkspaceTrustOwner(args), input.store)
    )
    await prepareCodexProviderIntegrations(id, {
      hooksEnabled: () => isAgentStatusHooksEnabledForAgent(getSettings?.(), THIRD_PARTY_CODEX),
      ...(trust && input.cwd && resolve(input.cwd) === resolve(workspace)
        ? { trustedWorkspace: workspace }
        : {})
    })
    const env = await withCliRuntimeOnPathAsync(executable, prepared.env)
    const shim =
      process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(executable)
        ? resolveWindowsCmdShim(executable, env)
        : null
    const program = shim?.program ?? executable
    if (!isAbsolute(program) || (process.platform === 'win32' && !/\.exe$/i.test(program))) {
      throw new CodexProviderTerminalError('unsupportedExecutable')
    }
    if (shim?.env?.NODE_PATH) {
      env.NODE_PATH = shim.env.NODE_PATH
    }
    const prefix = shim?.prefixArgs ?? []
    const argv = [...prefix]
    const end = invocation.args.indexOf('--')
    if (!invocation.args.slice(0, end === -1 ? undefined : end).includes('--no-daemon')) {
      const probeEnv = { ...env }
      delete probeEnv[CODEX_PROVIDER_KEY_ENV]
      const help = await runProcess({
        program,
        args: [...prefix, '--help'],
        env: probeEnv,
        cwd: workspace,
        timeoutMs: 5000
      })
      if (help.code !== 0) {
        throw new CodexProviderTerminalError('isolationCheckFailed')
      }
      if (help.stdout.includes('--no-daemon')) {
        argv.push('--no-daemon')
      }
    }
    // Add only host-created relay URLs after command validation and the executable probe.
    // Never let a project table contribute a command, headers or environment to this server.
    const reserved = prepared.reservedMcpNames
    if (input.pluginMcp && reserved && input.cwd && resolve(input.cwd) === resolve(workspace)) {
      const mcp = await input.pluginMcp.prepare(THIRD_PARTY_CODEX, args.worktreeId, workspace)
      if (mcp) {
        const taken = new Set(reserved)
        for (const server of mcp.servers) {
          const name = freeBotToolName(server.name, taken)
          taken.add(name)
          prepared.args.push(
            '-c',
            `mcp_servers.${name}={url=${JSON.stringify(server.url)},bearer_token_env_var="${MCP_RELAY_TOKEN}"}`
          )
        }
        env[MCP_RELAY_TOKEN] = mcp.token
      }
    }
    binding()
    return {
      program,
      args: [
        ...argv,
        ...prepared.args,
        '-m',
        invocation.model ?? prepared.provider.model,
        ...invocation.args
      ],
      env
    }
  }
}
