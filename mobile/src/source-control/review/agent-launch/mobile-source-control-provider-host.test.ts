import { expect, it } from 'vitest'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../../../src/shared/agent-launch/contracts/agent-launch-runtime-capability'
import { translate } from '../../../i18n/mobile-i18n'
import { resolveMobileSourceControlLaunchAgent } from './mobile-source-control-launch-agent'

it('rejects the same provider ID on another host when a saved fix targets a specific runtime', () => {
  const context = {
    settings: {
      defaultTuiAgent: 'codex',
      defaultCodexProviderId: 'west',
      codexProviders: [{ id: 'west', name: 'West', enabled: true, model: 'chat', models: [] }],
      sourceControlAi: {
        actions: {
          fixChecks: {
            agentId: 'codex-third-party',
            codexProviderId: 'west',
            codexProviderHostKey: 'runtime:original'
          }
        }
      }
    },
    detectedAgents: ['codex', 'codex-third-party'],
    repo: null
  }
  const resolve = (executionHostId: `runtime:${string}`) =>
    resolveMobileSourceControlLaunchAgent(context, 'fixChecks', translate, {
      executionHostId,
      hostCapabilities: [AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY],
      registeredAgents: null
    })
  expect(resolve('runtime:original')).toMatchObject({
    kind: 'agent',
    agent: 'codex-third-party',
    codexProviderId: 'west'
  })
  expect(resolve('runtime:other').kind).toBe('unavailable')
})
