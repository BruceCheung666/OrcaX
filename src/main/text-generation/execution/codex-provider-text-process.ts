import { isCodexProviderId } from '../../../shared/agent-accounts/codex/codex-providers'
import { delimiter, isAbsolute } from 'node:path'
import { runProcess } from '@orca/process-host'
import { resolveWindowsCmdShim } from '@orca/process-host/windows-cmd-shim-resolution'
import {
  processEnvWithoutAgentSession,
  stripInheritedAgentSessionEnv
} from '../../../shared/agent-launch/startup/parent-agent-session-env'
import { readEnvironmentVariable } from '../../../shared/shell/launch/environment-overlay'
import { withCliRuntimeOnPathAsync } from '../../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { codexTextProvider } from '../../../shared/source-control/ai/generation/codex-provider-text-models'
import {
  supportsCodexTextOptions,
  type CodexTextOptions
} from '../../../shared/source-control/ai/generation/codex-provider-text-plan'
import { resolveCodexProviderExecutable } from '../../codex-cli/codex-provider-command'
import type { SourceControlAiSettingsInput } from '../../../shared/source-control/ai/source-control-ai-operation-resolution'

export async function codexTextBinary(
  env?: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  configured?: string
) {
  const base = { ...(env ?? processEnvWithoutAgentSession()) }
  stripInheritedAgentSessionEnv(base)
  const pathEnv = (readEnvironmentVariable(base, 'PATH') ?? '')
    .split(delimiter)
    .filter(isAbsolute)
    .join(delimiter)
  const binary = await resolveCodexProviderExecutable(configured, { pathEnv, signal })
  return binary ? { binary, pathEnv, base } : null
}

export async function prepareCodexTextProcess(input: {
  getSettings: () => SourceControlAiSettingsInput
  codexProviderId: string
  options: CodexTextOptions
  cwd: string
  env?: NodeJS.ProcessEnv
  signal: AbortSignal
}) {
  const { getSettings, codexProviderId, options, cwd, signal } = input
  if (!isCodexProviderId(codexProviderId)) {
    return null
  }
  const settings = getSettings()
  const provider = codexTextProvider(settings, codexProviderId)
  if (!provider || !supportsCodexTextOptions(provider, options)) {
    return null
  }
  const executable = await codexTextBinary(
    input.env,
    signal,
    settings.agentCmdOverrides?.['codex-third-party']
  )
  if (!executable) {
    return null
  }
  const { binary, pathEnv, base } = executable
  // Relative PATH entries must not let checkout content supply the executable or its interpreter.
  for (const name of Object.keys(base)) {
    if (/^(PATH|NODE_EXTRA_CA_CERTS|LD_.*|DYLD_.*|ORCA_SEQUENCED_.*)$/i.test(name)) {
      delete base[name]
    }
  }
  base.PATH = pathEnv
  const { prepareCodexProviderLaunch, CODEX_PROVIDER_KEY_ENV } =
    await import('../../codex/providers/codex-provider-runtime')
  signal.throwIfAborted()
  const prepared = await prepareCodexProviderLaunch(
    settings,
    codexProviderId,
    base,
    options.model,
    cwd
  )
  if (prepared.env.CODEX_HOME !== prepared.home || !prepared.env[CODEX_PROVIDER_KEY_ENV]) {
    return null
  }
  const env = await withCliRuntimeOnPathAsync(binary, prepared.env, { signal })
  const shim =
    process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(binary)
      ? resolveWindowsCmdShim(binary, env)
      : null
  const program = shim?.program ?? binary
  if (!isAbsolute(program) || (process.platform === 'win32' && !/\.exe$/i.test(program))) {
    return null
  }
  if (shim?.env?.NODE_PATH) {
    env.NODE_PATH = shim.env.NODE_PATH
  }
  const prefix = shim?.prefixArgs ?? []
  const probeEnv = { ...env }
  delete probeEnv[CODEX_PROVIDER_KEY_ENV]
  const help = await runProcess({
    program,
    args: [...prefix, '--help'],
    cwd,
    env: probeEnv,
    signal,
    timeoutMs: 5000
  })
  signal.throwIfAborted()
  if (help.code !== 0) {
    return null
  }
  const args = [
    ...prefix,
    ...(help.stdout.includes('--no-daemon') ? ['--no-daemon'] : []),
    ...prepared.args
  ]
  const current = () => {
    const latest = codexTextProvider(getSettings(), codexProviderId)
    return (
      latest !== null &&
      latest.apiKeyEnv === provider.apiKeyEnv &&
      latest.baseUrl === provider.baseUrl &&
      supportsCodexTextOptions(latest, options)
    )
  }
  const token = env[CODEX_PROVIDER_KEY_ENV]
  const isProviderOutputSafe = (text: string | Buffer) => !!token && !text.includes(token)
  return { program, args, env, probeEnv, isProviderOutputSafe, current }
}
