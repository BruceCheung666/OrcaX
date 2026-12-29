import { CODEX_DISABLE_PLUGINS_ARGS } from '../codex-cli/codex-read-only-app-server-args'
import { join } from 'node:path'
import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import type { AvatarImageAgent } from '#shared/avatar-generation/avatar-generation-contract'
import type { SourceControlAiSettingsInput } from '#shared/source-control/ai/source-control-ai-operation-resolution'
import { codexTextProvider } from '#shared/source-control/ai/generation/codex-provider-text-models'
import { generationArgumentText } from '#shared/source-control/ai/generation/generation-argument'
import {
  findSourceControlAgentBinary,
  spawnSourceControlAgent
} from '../text-generation/execution/source-control-agent-launch'
import { prepareSourceControlReadOnlyPlan } from '../text-generation/policies/source-control-read-only-policy'

export const PROMPT_FILE = 'prompt.txt'
const AGENT_BINARIES: Record<Exclude<AvatarImageAgent, typeof THIRD_PARTY_CODEX>, string> = {
  codex: 'codex',
  grok: 'grok',
  antigravity: 'agy'
}

// agy makes images only through its built-in image-generator subagent, which saves under its own home.
const ANTIGRAVITY_IMAGE_STEER =
  'Use the image-generator subagent for this and wait for it to finish. Do not copy, move or save the image yourself.'

function agentArgs(agent: AvatarImageAgent, cwd: string, prompt: string): string[] {
  if (agent === 'codex') {
    // Read-only: the image tool saves under CODEX_HOME by itself; the run needs no shell or writes.
    // Low effort makes the same picture about a fifth faster than a high default.
    return [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      'read-only',
      ...CODEX_DISABLE_PLUGINS_ARGS,
      '-c',
      'model_reasoning_effort="low"',
      '-C',
      cwd,
      '-'
    ]
  }
  if (agent === 'antigravity') {
    // Headless agy denies every tool that would ask for approval, so it can't run commands or write files.
    return [
      '-p',
      `${ANTIGRAVITY_IMAGE_STEER} ${prompt}`,
      '--output-format',
      'stream-json',
      '--print-timeout',
      '230s'
    ]
  }
  // The image tool is the only tool and the only one allowed; dontAsk refuses anything else,
  // and with Grok's default config it refuses the image tool too unless allowed by name.
  return [
    '--prompt-file',
    join(cwd, PROMPT_FILE),
    '--permission-mode',
    'dontAsk',
    '--tools',
    'image_gen',
    '--allow',
    'image_gen',
    '--disable-web-search',
    // Low effort makes the same picture about a fifth faster.
    '--reasoning-effort',
    'low',
    '--output-format',
    'streaming-json',
    '--cwd',
    cwd
  ]
}

export type AvatarAgentInput = {
  agent: AvatarImageAgent
  codexProviderId?: string
  getSettings?: () => SourceControlAiSettingsInput
  prompt: string
  env: NodeJS.ProcessEnv | undefined
  signal: AbortSignal
}

export async function prepareAvatarImageLaunch(input: AvatarAgentInput, cwd: string) {
  const { agent, prompt, signal, codexProviderId, getSettings, env } = input
  if (agent === THIRD_PARTY_CODEX) {
    if (!getSettings || !codexProviderId) {
      return null
    }
    const provider = codexTextProvider(getSettings(), codexProviderId)
    if (!provider) {
      return null
    }
    const { prepareCodexTextProcess } =
      await import('../text-generation/execution/codex-provider-text-process')
    const prepared = await prepareCodexTextProcess({
      getSettings,
      cwd,
      codexProviderId,
      env,
      signal,
      options: { model: provider.model }
    })
    if (!prepared || !prepared.current()) {
      return null
    }
    const args = [
      ...prepared.args,
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--ephemeral',
      '-s',
      'read-only',
      '-m',
      provider.model,
      '-c',
      'features.shell_tool=false',
      '-c',
      'features.unified_exec=false',
      '-c',
      'features.hooks=false',
      '-C',
      cwd
    ]
    const probe = prepareSourceControlReadOnlyPlan({
      agentId: agent,
      plan: {
        binary: prepared.program,
        args,
        label: 'Third-party Codex',
        stdinPayload: prompt,
        codexProviderId,
        policyProbeArgs: prepared.args
      },
      target: { kind: 'local', cwd, env: prepared.probeEnv },
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      spawnAgent: spawnSourceControlAgent
    })
    const plan = await probe.result.finally(() => probe.processClosed)
    return {
      binary: prepared.program,
      env: prepared.env,
      args: [...plan.args.map(generationArgumentText), '-'],
      current: prepared.current,
      isProviderOutputSafe: prepared.isProviderOutputSafe
    }
  }
  if (codexProviderId !== undefined) {
    return null
  }
  const binary = await findSourceControlAgentBinary({
    cwd,
    env,
    useCwdForNative: true,
    binary: AGENT_BINARIES[agent],
    signal
  }).catch((error: unknown) => (signal.aborted ? null : Promise.reject(error)))
  return binary
    ? {
        binary,
        env,
        args: agentArgs(agent, cwd, prompt),
        isProviderOutputSafe: undefined,
        current: () => !getSettings?.().disabledTuiAgents?.includes(agent)
      }
    : null
}
