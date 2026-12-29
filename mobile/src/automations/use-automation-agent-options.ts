import { useState, useEffect } from 'react'
import { THIRD_PARTY_CODEX } from '../../../src/shared/agent-launch/catalog/agent-destination'
import { resolveCodexProvider } from '../../../src/shared/agent-accounts/codex/codex-providers'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { MobileNewTabAgentOption } from '../session/agent-launch/mobile-new-tab-agent-options'
import type { useAutomationEditorDraft } from './use-automation-editor-draft'
import { loadAutomationAgents } from './automation-target-inventory'

export function useAutomationAgentOptions(
  props: { client: RpcClient; connected: boolean },
  setup: Parameters<typeof loadAutomationAgents>[1] | undefined,
  { draft, setDraft, original }: ReturnType<typeof useAutomationEditorDraft>,
  chosenAgent: { readonly current: ReturnType<typeof useAutomationEditorDraft>['draft']['agentId'] }
) {
  const [agents, setAgents] = useState<MobileNewTabAgentOption[]>([])
  const [agentsLoading, setAgentsLoading] = useState(true)
  // The agent check's failure, kept untranslated: its line follows the language and its kind is read from it.
  const [agentFailure, setAgentFailure] = useState<{ failure: unknown } | null>(null)
  const [agentReload, setAgentReload] = useState(0)
  useEffect(() => {
    if (!setup || !props.connected) {
      setAgentsLoading(false)
      setAgents([])
      setAgentFailure(null)
      return
    }
    let active = true
    const generation = props.client.getGeneration?.()
    setAgentsLoading(true)
    setAgents([])
    setAgentFailure(null)
    void loadAutomationAgents(
      props.client,
      setup,
      draft.workspaceMode === 'existing' ? draft.workspaceId || undefined : undefined
    )
      .then((options) => {
        if (!active || generation !== props.client.getGeneration?.()) {
          return
        }
        setAgents(options)
        const chosen = options.find((option) => option.agent === chosenAgent.current) ?? options[0]
        const agentId = chosen?.agent ?? null
        // The default agent is part of the untouched form, not an edit to ask about.
        const codexProviderId =
          agentId === THIRD_PARTY_CODEX ? resolveCodexProvider(chosen ?? {})?.id : undefined
        if (!original.current.agentId) {
          Object.assign(original.current, { agentId, codexProviderId })
        }
        setDraft((current) =>
          current.agentId ? current : { ...current, agentId, codexProviderId }
        )
      })
      .catch((failure: unknown) => {
        if (active && generation === props.client.getGeneration?.()) {
          setAgents([])
          setAgentFailure({ failure })
        }
      })
      .finally(() => {
        if (active && generation === props.client.getGeneration?.()) {
          setAgentsLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [
    props.client,
    props.connected,
    setup,
    draft.workspaceMode,
    draft.workspaceId,
    agentReload,
    chosenAgent,
    original,
    setDraft
  ])
  return {
    agents,
    agentsLoading,
    agentFailure,
    reloadAgents: () => setAgentReload((value) => value + 1)
  }
}
