import { expect, it } from 'vitest'
import { draftToQuickCommand, quickCommandToDraft } from './quick-command-draft'
import { buildMobileQuickCommandLaunch } from './quick-commands'

it('round-trips the saved provider separately from the prompt and refuses an unbound command', () => {
  const command = {
    action: 'agent-prompt' as const,
    id: 'quick-west',
    label: 'Review',
    prompt: 'Read this',
    agent: 'codex-third-party' as const,
    codexProviderId: 'west',
    executionHostId: 'runtime:west' as const,
    scope: { type: 'global' as const }
  }
  const draft = quickCommandToDraft(command)
  const restored = draftToQuickCommand(draft)
  expect(restored).toMatchObject({ agent: 'codex-third-party', codexProviderId: 'west' })
  expect(restored && buildMobileQuickCommandLaunch(restored, 'runtime:east')).toBeNull()
  expect(restored && buildMobileQuickCommandLaunch(restored, 'local')).toBeNull()
  expect(restored && buildMobileQuickCommandLaunch(restored, 'runtime:west')).toEqual({
    agent: 'codex-third-party',
    codexProviderId: 'west',
    options: { agentPrompt: 'Read this' }
  })
  expect(draftToQuickCommand({ ...draft, executionHostId: undefined })).toBeNull()
  expect(draftToQuickCommand({ ...draft, codexProviderId: undefined })).toBeNull()
  expect(buildMobileQuickCommandLaunch({ ...command, codexProviderId: undefined })).toBeNull()
})
