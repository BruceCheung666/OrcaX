import { describe, expect, it } from 'vitest'
import { resolveAgentStartupPlanInputs } from './agent-startup-plan-inputs'
import { buildAgentStartupPlan } from './tui-agent-startup'
import { buildAgentResumeStartupPlan } from './tui-agent-resume-startup'
import { parseCodexProviderCommand } from './codex-provider-command'
import { assertCodexProviderAttachment, pinnedCodexProviderId } from './codex-provider-destination'
import { buildShellCommandFromArgv } from './tui-agent-startup-shell'

describe('Third-party Codex terminal isolation', () => {
  it.each(['posix', 'powershell', 'cmd'] as const)(
    'keeps a %s prompt literal across the argv boundary',
    (shell) => {
      const prompt = 'Show "quotes" & $HOME | $(env) --profile other'
      const command = buildShellCommandFromArgv(
        ['codex', '-m', 'local/sample', '-c', 'model_reasoning_effort="high"', '--', prompt],
        shell
      )
      expect(parseCodexProviderCommand(command, shell)).toEqual({
        program: 'codex',
        model: 'local/sample',
        args: ['-c', 'model_reasoning_effort="high"', '--', prompt]
      })
    }
  )

  it('uses a host default only for a fresh launch without an explicit provider', () => {
    const provider = {
      id: 'blue',
      name: 'Blue',
      model: 'local/base',
      models: ['local/base'],
      enabled: true,
      baseUrl: 'https://example.test/v1'
    }
    const request = {
      agent: 'codex-third-party',
      settings: {
        codexProviders: [provider, { ...provider, id: 'removed', enabled: false }],
        defaultCodexProviderId: 'blue'
      },
      platform: 'linux',
      shell: 'posix',
      isRemote: false
    } satisfies Parameters<typeof resolveAgentStartupPlanInputs>[0]
    const input = resolveAgentStartupPlanInputs(request)
    const start = buildAgentStartupPlan({ ...input, prompt: '', allowEmptyPromptLaunch: true })
    expect(start?.codexProviderId).toBe('blue')
    expect(parseCodexProviderCommand(start!.launchCommand, 'posix').model).toBe('local/base')
    for (const codexProviderId of ['removed', 'missing']) {
      expect(() => resolveAgentStartupPlanInputs({ ...request, codexProviderId })).toThrow()
    }
    expect(() => resolveAgentStartupPlanInputs({ ...request, settings: {} })).toThrow()
    expect(
      resolveAgentStartupPlanInputs({ ...request, agent: 'codex' }).codexProviderId
    ).toBeUndefined()
  })

  it('retains an explicitly selected provider and model through sleep and a changed working directory', () => {
    const agent = 'codex-third-party'
    const provider = {
      id: 'blue',
      name: 'Blue',
      model: 'local/base',
      apiKeyEnv: 'PRIVATE_AUTH',
      models: ['local/sample'],
      enabled: true,
      baseUrl: 'https://example.test/v1'
    }
    const settings = {
      codexProviders: [provider, { ...provider, id: 'green', name: 'Green' }],
      defaultCodexProviderId: 'green',
      agentDefaultEnv: {
        [agent]: {
          LANG: 'en_GB',
          PRIVATE_AUTH: 'secret-example',
          TRACKER_MCP_KEY: 'previous-launch-example',
          ORCAX_CODEX_PROVIDER_MCP_TOKEN: 'previous-relay-example',
          OPENAI_API_KEY: 'official-example',
          ORCAX_CODEX_PROVIDER_API_KEY: 'transient-example'
        }
      }
    }
    const input = resolveAgentStartupPlanInputs({
      agent,
      codexProviderId: 'blue',
      settings,
      platform: 'linux',
      shell: 'posix',
      isRemote: false,
      sessionOptions: { model: 'local/sample', effort: 'high', serviceTier: 'priority' }
    })
    const start = buildAgentStartupPlan({ ...input, prompt: 'check this' })
    expect(start?.codexProviderId).toBe('blue')
    expect(start?.launchConfig.codexProviderId).toBe('blue')
    expect(start?.launchConfig.agentEnv).toEqual({ LANG: 'en_GB' })
    expect(start?.env).toEqual({ LANG: 'en_GB' })
    const fresh = parseCodexProviderCommand(start!.launchCommand, 'posix')
    expect(fresh.model).toBe('local/sample')
    expect(fresh.args.join(' ')).toMatch(/model_reasoning_effort=["']?high/)
    expect(fresh.args.join(' ')).toMatch(/service_tier=["']?priority/)
    expect(fresh.args.slice(-2)).toEqual(['--', 'check this'])
    const restore = buildAgentResumeStartupPlan({
      agent,
      ...start!.launchConfig,
      cmdOverrides: {},
      platform: 'linux',
      launchCwd: '/new',
      providerSession: { key: 'session_id', id: 'saved-1', cwd: '/saved folder' }
    })
    expect(restore?.codexProviderId).toBe('blue')
    const resumed = parseCodexProviderCommand(restore!.launchCommand, 'posix', 'saved-1')
    expect(resumed.workspace).toBe('/saved folder')
    expect(resumed.model).toBe('local/sample')
    expect(resumed.args.slice(-2)).toEqual(['resume', 'saved-1'])
  })

  it('requires a named launch to match the existing PTY before it replaces any viewer', () => {
    expect(() => assertCodexProviderAttachment({}, 'blue')).not.toThrow()
    expect(() => assertCodexProviderAttachment({ codexProviderId: 'blue' }, 'blue')).not.toThrow()
    expect(() => assertCodexProviderAttachment({ codexProviderId: 'green' }, 'blue')).toThrow()
    expect(() =>
      assertCodexProviderAttachment({ launchAgent: 'codex-third-party' }, undefined)
    ).toThrow()
    expect(() =>
      assertCodexProviderAttachment({ launchAgent: 'codex', codexProviderId: 'blue' }, 'blue')
    ).toThrow()
  })

  it('binds restores to both the original host provider and the actual session', () => {
    expect(pinnedCodexProviderId('codex-third-party', undefined, 'blue')).toBe('blue')
    expect(() => pinnedCodexProviderId('codex-third-party', 'green', 'blue')).toThrow()
    expect(() => pinnedCodexProviderId('codex-third-party', undefined)).toThrow()
    expect(() => pinnedCodexProviderId('codex', undefined, 'blue')).toThrow()
    expect(parseCodexProviderCommand('codex resume thread-1', 'posix', 'thread-1').args).toEqual([
      'resume',
      'thread-1'
    ])
    expect(() => parseCodexProviderCommand('codex fork thread-2', 'posix', 'thread-1')).toThrow()
    expect(() => parseCodexProviderCommand('codex', 'posix', 'thread-1')).toThrow()
  })

  it('rejects commands that can redirect a credential or start a different program', () => {
    for (const command of [
      'exec codex',
      'codex ; env',
      'codex --profile second',
      'codex --remote=ws://localhost',
      'codex --oss',
      'codex -c model_provider=other',
      'codex --config=model_providers.other.url=other',
      'codex -c shell_environment_policy.inherit=all',
      'codex -m model -m other',
      'codex -c "model_reasoning_effort=low\nmodel_provider=other"',
      'codex resume --last',
      'codex -- text --config=x'
    ]) {
      expect(() => parseCodexProviderCommand(command, 'posix')).toThrow()
    }
  })
})
