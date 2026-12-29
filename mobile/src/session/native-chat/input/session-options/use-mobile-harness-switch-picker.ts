import { buildTargetSessionOptions, buildTargetSwitchPatch } from './mobile-harness-switch-options'
export { buildTargetSessionOptions, buildTargetSwitchPatch }
import {
  codexProviderModelOptions,
  resolveCodexProvider,
  type CodexProvidersSettings
} from '../../../../../../src/shared/agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../../../../../src/shared/agent-launch/catalog/agent-destination'
import {
  mobileProviderSettings,
  supportsCodexProviders
} from '../../../../agents/mobile-codex-providers'
import { useCallback, useMemo } from 'react'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../../../src/shared/agent-session/capabilities/agent-session-runtime-capabilities'
import { AGENT_SESSION_MODEL_EFFORT_DISCOVERY_CAPABILITY } from '../../../../../../src/shared/agent-session/capabilities/structured-agent-session-surface-capabilities'
import type {
  SessionOptionDescriptor,
  SessionOptionValue
} from '../../../../../../src/shared/native-chat/input/native-chat-session-options'
import { mobileTuiAgentLabel } from '../../../../agents/mobile-tui-agents'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import {
  useHostTargetModelChoices,
  type HostModelChoices
} from '../../../../bots/settings/use-bot-model-choices'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import { useMobileAgentLaunchQueries } from '../../../agent-launch/mobile-agent-launch-queries'
import { newTabAgentOptionsFrom } from '../../../agent-launch/mobile-new-tab-agent-loader'
import { useMobileNewTabChatAvailability } from '../../../agent-launch/mobile-workspace-chat-availability-query'
import { isFloatingWorkspaceWorktreeId } from '../../../floating-workspace'
import type { MobileStructuredHarnessSwitch } from '../../agent-session/mobile-structured-agent-session-contract'
import { useMobileRegisteredAgentsState } from '../../agent-session/use-mobile-registered-agent'

export type MobileHarnessSwitchAgentOption = { agent: string; label: string }
export type MobileHarnessSwitchPickerContext = {
  client: RpcClient | null
  hostId: string
  worktreeId: string
  connected: boolean
  hostCapabilities?: readonly string[] | null
}
export type MobileHarnessSwitchPickerData = {
  agents: readonly MobileHarnessSwitchAgentOption[]
  providerSettings?: CodexProvidersSettings
  inventoryFailed: boolean
  retryInventory: () => void
  targetDescriptors: SessionOptionDescriptor[]
  targetModelLabel?: string
  setTargetOption: (id: string, value: SessionOptionValue) => Promise<boolean>
}

export function harnessSwitchTargetWorktree(worktreeId: string): string | undefined {
  if (
    !worktreeId ||
    isFloatingWorkspaceWorktreeId(worktreeId) ||
    worktreeId.startsWith('shared:')
  ) {
    return undefined
  }
  return worktreeId.startsWith('id:') ? worktreeId : `id:${worktreeId}`
}

export function useMobileHarnessSwitchPicker(args: {
  harnessSwitch: MobileStructuredHarnessSwitch
  context: MobileHarnessSwitchPickerContext
  sheetOpen: boolean
}): MobileHarnessSwitchPickerData {
  const { harnessSwitch, context, sheetOpen } = args
  const t = useMobileTranslation()
  const modelRowLabel = t('chat.sessionOptionCopy.model', 'Model')
  const { client, hostId, worktreeId, connected, hostCapabilities } = context
  const { activeAgent, selectedAgent, pendingSwitch, unavailableReason } = harnessSwitch
  const canQuery = Boolean(activeAgent && client && connected && sheetOpen)
  const { detection, settings, target } = useMobileAgentLaunchQueries({
    hostId,
    client,
    worktreeId,
    hostCapabilities,
    enabled: canQuery,
    observeLoaded: sheetOpen
  })
  const registered = useMobileRegisteredAgentsState(client, canQuery)
  const detected = detection.data?.kind === 'detected' ? detection.data : null
  const { availableChatAgents } = useMobileNewTabChatAvailability({
    client,
    connected,
    open: canQuery,
    hostId,
    hostCapabilities,
    structuredHost:
      hostCapabilities?.includes(STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY) === true,
    allowChatOnly: true,
    worktreeId,
    target,
    detectedReady: detected !== null,
    detectionSettled: detected !== null && !detection.isFetching,
    detectedRepo: detected?.repo ?? null,
    detectionError: detection.isError,
    settingsData: settings.data?.settings,
    hasSettings: Boolean(settings.data),
    onWakeRelayedHost: () => void detection.refetch({ cancelRefetch: false })
  })
  const providerSettings = useMemo(
    () =>
      supportsCodexProviders(hostCapabilities)
        ? mobileProviderSettings(settings.data?.settings)
        : {},
    [hostCapabilities, settings.data]
  )

  const agents = useMemo<MobileHarnessSwitchAgentOption[]>(() => {
    const rows: MobileHarnessSwitchAgentOption[] = []
    const seen = new Set<string>()
    const add = (agent: string, label?: string) => {
      if (agent && !seen.has(agent)) {
        seen.add(agent)
        rows.push({ agent, label: label ?? mobileTuiAgentLabel(agent) })
      }
    }
    if (registered.rows && detected && settings.data) {
      const chatAgents = new Set(registered.rows.map((r) => r.agent))
      const ids = availableChatAgents
        ? [...detected.detectedAgents, ...availableChatAgents]
        : detected.detectedAgents
      for (const opt of newTabAgentOptionsFrom(settings.data.settings, ids)) {
        if (
          chatAgents.has(opt.agent) &&
          (opt.agent !== THIRD_PARTY_CODEX || supportsCodexProviders(hostCapabilities))
        ) {
          add(opt.agent, opt.label)
        }
      }
    }
    if (activeAgent && !seen.has(activeAgent)) {
      rows.unshift({ agent: activeAgent, label: mobileTuiAgentLabel(activeAgent) })
      seen.add(activeAgent)
    }
    if (selectedAgent) {
      add(selectedAgent)
    }
    return rows
  }, [
    activeAgent,
    availableChatAgents,
    detected,
    hostCapabilities,
    registered.rows,
    selectedAgent,
    settings.data
  ])

  const targetAgent =
    pendingSwitch &&
    unavailableReason === null &&
    pendingSwitch.agent !== THIRD_PARTY_CODEX &&
    pendingSwitch.agent !== activeAgent
      ? pendingSwitch.agent
      : null
  const hostChoices = useHostTargetModelChoices(client, connected, {
    agent: targetAgent,
    worktree: harnessSwitchTargetWorktree(worktreeId),
    scopeKey: `${hostId}\n${worktreeId}\n${targetAgent ?? ''}`,
    pickedModel: pendingSwitch?.model,
    supportsEffortDiscovery:
      hostCapabilities?.includes(AGENT_SESSION_MODEL_EFFORT_DISCOVERY_CAPABILITY) === true
  })
  const host = useMemo<HostModelChoices | null>(() => {
    if (pendingSwitch?.agent !== THIRD_PARTY_CODEX) {
      return hostChoices
    }
    const provider =
      pendingSwitch.codexProviderId &&
      resolveCodexProvider(providerSettings, pendingSwitch.codexProviderId)
    return provider
      ? {
          seed: { model: provider.model },
          catalog: {
            origin: 'probe',
            fetchedAt: 0,
            models: codexProviderModelOptions(provider),
            listingNamesConfiguredModel: true
          }
        }
      : null
  }, [hostChoices, pendingSwitch?.agent, pendingSwitch?.codexProviderId, providerSettings])
  const disabled = unavailableReason !== null || harnessSwitch.switching
  const { descriptors: targetDescriptors, modelLabel: targetModelLabel } = useMemo(
    () => buildTargetSessionOptions({ pendingSwitch, host, disabled, modelRowLabel }),
    [disabled, host, modelRowLabel, pendingSwitch]
  )
  const retryRegistered = registered.retry
  const retryInventory = useCallback(() => {
    void detection.refetch()
    void settings.refetch()
    retryRegistered()
  }, [detection, retryRegistered, settings])
  const setTargetOption = useCallback(
    async (id: string, value: SessionOptionValue) => {
      const p = buildTargetSwitchPatch({ harnessSwitch, host, descriptorId: id, value })
      const perm = harnessSwitch.pickedTargetSelection?.permissionMode
      return p
        ? harnessSwitch.switchTo(
            p.agent,
            p.options,
            p.modelLabel,
            perm,
            harnessSwitch.pendingSwitch?.codexProviderId
          )
        : false
    },
    [harnessSwitch, host]
  )
  const inventoryFailed =
    canQuery &&
    unavailableReason === null &&
    (detection.isError || settings.isError || registered.failed)
  return useMemo(
    () => ({
      agents,
      providerSettings,
      inventoryFailed,
      retryInventory,
      targetDescriptors,
      targetModelLabel,
      setTargetOption
    }),
    [
      agents,
      providerSettings,
      inventoryFailed,
      retryInventory,
      setTargetOption,
      targetDescriptors,
      targetModelLabel
    ]
  )
}
