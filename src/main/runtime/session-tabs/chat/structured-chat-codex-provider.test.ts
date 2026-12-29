import { randomUUID } from 'node:crypto'
import { mkdir, realpath, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import {
  createStructuredAgentSessionOperationId,
  structuredAgentSessionCreateFingerprint
} from '#shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { codexProviderHome } from '../../../codex-provider-access/codex-provider-paths'
import {
  authorityProfile,
  openAuthorityRuntime,
  root
} from '../../agent-session/lifecycle/structured-agent-session-tab-authority.test-support'
import { prepareStructuredAgentSessionCreateForWorktree } from '../../rpc/methods/structured-sessions/creation/structured-agent-session-create'

const agent = 'codex-third-party'

async function openProviderChatHost() {
  const rig = await authorityProfile([])
  rig.profile.updateSettings({
    agentWorkspaceTrustEnabled: false,
    nativeChatInheritShellEnvironment: false,
    defaultCodexProviderId: 'alpha',
    codexProviders: ['alpha', 'beta'].map((id) => ({
      id,
      name: id,
      enabled: true,
      baseUrl: `https://${id}.example.invalid`,
      model: 'shared',
      models: ['shared', `only-${id}`]
    }))
  })
  return openAuthorityRuntime(rig)
}

it('keeps the selected Codex catalog and switch destination independent of the host default', async () => {
  const { runtime, host, workspace, store, profile } = await openProviderChatHost()
  const caller = { callerKey: 'desktop' }
  const sessionId = 'chat-beta'
  const prepare = (model: string) => {
    const request = {
      worktree: `id:${workspace}`,
      agent,
      codexProviderId: 'beta',
      options: { model }
    } as const
    return prepareStructuredAgentSessionCreateForWorktree({
      ...request,
      runtime,
      ensureHost: async () => host,
      caller,
      atRest: true,
      envelope: {
        sessionId,
        clientOperationId: createStructuredAgentSessionOperationId(randomUUID),
        expectedRuntimeFence: null,
        payloadFingerprint: structuredAgentSessionCreateFingerprint({ sessionId, ...request })
      }
    })
  }
  await expect(prepare('only-alpha')).rejects.toMatchObject({
    refusal: { code: 'agent_session_operation_invalid', details: { reason: 'optionRejected' } }
  })
  const { attachParams } = await prepare('only-beta')
  const created = await host.create(caller, attachParams)
  expect(created.ok, created.ok ? undefined : created.refusal.message).toBe(true)
  const record = store.getRecord(sessionId)!
  expect(record).toMatchObject({
    accountHome: { kind: agent, codexProviderId: 'beta' },
    options: { model: 'only-beta' }
  })
  const catalog = await runtime.parts.chatHost.structuredAgentModelCatalog()
  expect(await catalog?.read({ agent, sessionId })).toMatchObject({
    models: [{ id: 'shared' }, { id: 'only-beta' }]
  })
  profile.updateSettings({ defaultCodexProviderId: 'beta' })
  expect(await host.deps.resolveSwitchAccountHome?.(agent, record, undefined, 'alpha')).toEqual({
    kind: agent,
    codexProviderId: 'alpha'
  })
})

it('limits CLI adoption to the selected Codex provider when thread IDs collide', async () => {
  const { runtime, workspace } = await openProviderChatHost()
  const thread = '11111111-1111-4111-8111-111111111111'
  const transcript = async (id: string) => {
    const dir = join(codexProviderHome(id), 'sessions', '2026', '01', '01')
    await mkdir(dir, { recursive: true })
    const path = join(dir, `rollout-2026-01-01T00-00-00-${thread}.jsonl`)
    const meta = { type: 'session_meta', payload: { id: thread, cwd: root } }
    await writeFile(path, `${JSON.stringify(meta)}\n`)
    return path
  }
  const alpha = await transcript('alpha')
  const beta = await transcript('beta')
  const cliSource = { workspaceId: workspace, paneKey: 'pane-beta' }
  const resume = (codexProviderId: string, transcriptPath: string) =>
    runtime.parts.chatHost.resolveStructuredAgentSessionCreateIntent({
      agent,
      codexProviderId: 'beta',
      worktree: `id:${workspace}`,
      envelope: {
        sessionId: 'chat-resume',
        clientOperationId: createStructuredAgentSessionOperationId(randomUUID)
      },
      resumeFrom: { providerSessionId: thread, cliSource },
      structuredAgentCliSourceEvidence: {
        rows: [
          {
            agentType: agent,
            codexProviderId,
            paneKey: cliSource.paneKey,
            worktreeId: workspace,
            connectionId: null,
            state: 'done',
            prompt: '',
            stateStartedAt: 1,
            receivedAt: 1,
            providerSession: { key: 'session_id', id: thread, transcriptPath }
          }
        ]
      }
    })
  const refusal = { refusal: { code: 'agent_session_identity_required' } }
  await expect(resume('alpha', beta)).rejects.toMatchObject(refusal)
  await expect(resume('beta', alpha)).rejects.toMatchObject(refusal)
  expect(await resume('beta', beta)).toMatchObject({
    codexProviderId: 'beta',
    accountHome: { kind: agent, codexProviderId: 'beta' },
    adopt: {
      transcriptPath: await realpath(beta),
      providerHandle: { codexProviderId: 'beta', nativeId: thread },
      source: {
        codexProviderId: 'beta',
        conversationStore: join(codexProviderHome('beta'), 'sessions')
      }
    }
  })
})
