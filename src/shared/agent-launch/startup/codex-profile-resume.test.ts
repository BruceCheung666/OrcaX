import { expect, it } from 'vitest'
import { resolveAgentStartupPlanInputs } from './agent-startup-plan-inputs'
import { buildAgentResumeStartupPlan } from './tui-agent-resume-startup'
import { buildAgentStartupPlan } from './tui-agent-startup'
import { tokenizeStartupCommand } from './tui-agent-startup-shell'

it('keeps a named Codex session’s model across a serialized terminal restore', () => {
  const id = '10000000-0000-4000-a000-000000000001'
  const profile = {
    id,
    name: 'Example',
    baseUrl: 'https://example.invalid/v1',
    apiKeyEnv: 'EXAMPLE_API_KEY',
    model: 'gpt-5.4',
    models: ['gpt-5.4', 'example/other']
  }
  for (const shell of ['posix', 'powershell', 'cmd'] as const) {
    const platform = shell === 'posix' ? 'linux' : 'win32'
    const inputs = resolveAgentStartupPlanInputs({
      agent: 'codex',
      settings: { codexProfiles: [profile], agentPermissionDefault: 'own' },
      shell,
      platform,
      isRemote: false,
      sessionOptions: { codexProfileId: id, model: 'example/other', effort: 'high' }
    })
    const start = buildAgentStartupPlan({ ...inputs, prompt: 'A private first message' })
    if (!start) {
      throw new Error('Missing launch')
    }
    const saved = JSON.stringify(start.launchConfig)
    expect(saved).not.toContain('A private first message')
    const restored: typeof start.launchConfig = JSON.parse(saved)
    const resumed = buildAgentResumeStartupPlan({
      ...restored,
      agent: 'codex',
      providerSession: { key: 'session_id', id: 'test-thread' },
      cmdOverrides: { codex: 'different-command' },
      shell,
      platform
    })
    if (!resumed) {
      throw new Error('Missing resume')
    }
    const command = tokenizeStartupCommand(resumed.launchConfig.agentArgs, shell)
    if (!command.ok) {
      throw new Error('Invalid launch')
    }
    expect(resumed.env?.ORCA_CODEX_PROFILE_ID).toBe(id)
    expect(resumed.launchCommand).toContain('example/other')
    expect(resumed.launchCommand).not.toContain('different-command')
    expect(command.tokens.filter((token) => profile.models.includes(token))).toEqual([
      'example/other'
    ])
    expect(command.tokens).toContain('model_reasoning_effort=high')
  }
})
