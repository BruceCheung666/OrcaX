import { useCallback, useMemo, useState, type ComponentProps } from 'react'
import { AgentLaunchDefaultsFields } from '@/components/agent/AgentLaunchDefaultsFields'
import { useAppStoreWithHostStatuses } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import { AgentLaunchPicker } from '@/components/agent/AgentLaunchPicker'
import { useAgentPickerDraftScope } from '@/components/agent/agent-launch-picker-drafts'
import { useAgentLaunchPickerInventory } from '@/components/agent/use-agent-launch-picker-inventory'
import { useAgentMenuObservation } from '@/components/agent/launch-menu/use-new-tab-agent-menu-rows'
import {
  buildAgentLaunchRouteInput,
  selectAgentLaunchRouteView,
  resolveHostCapabilities,
  type ProspectiveWorkspace
} from '@/lib/agent-session/launch/routing/agent-launch-route-input'
import { listedAgentIds } from '../../../../../shared/agent-launch/picker/agent-launch-picker-listing'
import { agentPickerDestinationReady } from '../../../../../shared/agent-launch/picker/agent-launch-picker-codex-provider'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import { automationCreateHostStableKey } from './automation-create-destination'
import type { AgentCatalogEntry } from '@/lib/agent-catalog/agent-catalog'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY } from '../../../../../shared/automations/automation-runtime-capabilities'
import { automationLegacyArguments } from '../../../../../shared/automations/launch/automation-legacy-arguments'
import type { AutomationAuthorityRef } from '../../../../../shared/automations/ownership/automation-owner-ref'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { draftExtraAgentArgsNeedFreshSession } from './automation-draft-model'
import { agentDetectionTargetForHost } from '@/lib/agent-session/launch/inventory/useAgentDetectionTarget'
import type { AgentPickerEntry } from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import { useAutomationAgentPickerEntries } from './use-automation-agent-picker-entries'
import { AutomationExtraAgentArgsField } from './AutomationExtraAgentArgsField'
import { AutomationSurfaceField } from './AutomationSurfaceField'
import type { AutomationDraft } from './AutomationEditorDialog'
import {
  pickAutomationLaunch,
  editAutomationLegacyDraft,
  editsSupplementalArguments
} from './automation-launch-draft'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

function legacyArgumentsDraft(draft: AutomationDraft): AutomationDraft {
  return {
    ...draft,
    extraAgentArgs:
      draft.launchArgumentsInput?.kind === 'legacy'
        ? draft.launchArgumentsInput.value
        : (automationLegacyArguments(draft.agentId, draft) ?? '')
  }
}

export function AutomationAgentLaunchPicker({
  draft,
  workspace,
  authority,
  visibleAgents,
  settings,
  surface,
  chatSupported,
  onDraftChange
}: {
  draft: AutomationDraft
  workspace: ProspectiveWorkspace
  authority?: AutomationAuthorityRef
  visibleAgents: AgentCatalogEntry[]
  settings: GlobalSettings | null
  surface: 'chat' | 'terminal'
  chatSupported: boolean | null
  onDraftChange: (updater: (current: AutomationDraft) => AutomationDraft) => void
}) {
  const t = useTranslate()
  const state = useAppStoreWithHostStatuses(selectAgentLaunchRouteView)
  const [menuOpen, setMenuOpen] = useState(false)
  const [catalogAgent, setCatalogAgent] = useState<AgentPickerEntry['agent']>()
  const route = buildAgentLaunchRouteInput(state, { agent: draft.agentId, workspace })
  const host = parseExecutionHostId(route.executionHostId)
  const hostKey = automationCreateHostStableKey(route.executionHostId) ?? undefined
  const detectionTarget = useMemo(
    () => agentDetectionTargetForHost(route.executionHostId, workspace.worktreeId),
    [route.executionHostId, workspace.worktreeId]
  )
  const capabilities =
    authority?.kind === 'desktop'
      ? [AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY]
      : authority?.kind === 'runtime'
        ? resolveHostCapabilities(state, `runtime:${authority.environmentId}`)
        : null
  const modern = capabilities?.includes(AUTOMATION_LAUNCH_SETUP_RUNTIME_CAPABILITY) === true
  // Launch setup's Permissions and Arguments fields read the agents while the menu is closed.
  const observation = useAgentMenuObservation({ workspace }, menuOpen || modern, detectionTarget)
  const supplemental = editsSupplementalArguments(draft, modern)
  const legacyDraft = supplemental
    ? {
        ...draft,
        extraAgentArgs:
          draft.launchArgumentsInput?.kind === 'supplemental'
            ? draft.launchArgumentsInput.value
            : draft.extraAgentArgs
      }
    : legacyArgumentsDraft(draft)
  const showLegacyArguments =
    surface === 'terminal' &&
    (!modern || Boolean(draft.extraAgentArgs || draft.launchArgumentsInput))
  const model: NewTabAgentMenuModel = useMemo(() => {
    if (observation.model.state === 'loading') {
      return observation.model
    }
    const visibleIds = new Set(
      listedAgentIds({
        detected: visibleAgents.map((agent) => agent.id),
        disabled:
          observation.preferences.disabledTuiAgents ??
          (host?.kind === 'local' ? settings?.disabledTuiAgents : undefined),
        kept: draft.agentId
      })
    )
    const observedRows = observation.model.rows.filter((row) => visibleIds.has(row.agent))
    const observedAgents = new Set(observedRows.map((row) => row.agent))
    const unreadyReason =
      observation.model.detection.detectedIds === null
        ? ('check-failed' as const)
        : ('not-installed' as const)
    const unreadyRows = visibleAgents
      .filter(({ id }) => visibleIds.has(id) && !observedAgents.has(id))
      .map(({ id }) => ({
        kind: 'chat-unavailable' as const,
        agent: id,
        reason: unreadyReason,
        executionHostId: host?.id
      }))
    return {
      ...observation.model,
      rows: [...observedRows, ...unreadyRows]
    }
  }, [
    observation.model,
    observation.preferences.disabledTuiAgents,
    visibleAgents,
    host?.id,
    host?.kind,
    settings?.disabledTuiAgents,
    draft.agentId
  ])

  const observed = useAgentLaunchPickerInventory(
    workspace.worktreeId,
    model,
    modern,
    catalogAgent ?? draft.agentId
  )
  const { entries, draftForEntry } = useAutomationAgentPickerEntries(
    observed,
    state,
    draft,
    workspace,
    visibleAgents,
    surface,
    hostKey
  )
  const selected = entries.find((entry) => entry.agent === draft.agentId)
  const scope = useAgentPickerDraftScope(
    JSON.stringify([workspace, authority, draft.agentId, draft.codexProviderId])
  )
  const onPick = useCallback<ComponentProps<typeof AgentLaunchPicker>['onPick']>(
    (agentId, accepted, entry, pickedSurface) => {
      if (agentId === THIRD_PARTY_CODEX && !(accepted?.codexProviderId ?? entry?.codexProviderId)) {
        return
      }
      onDraftChange((current) =>
        pickAutomationLaunch(
          current,
          agentId,
          accepted,
          pickedSurface,
          modern,
          surface,
          entry?.codexProviderId,
          hostKey
        )
      )
    },
    [onDraftChange, modern, surface, hostKey]
  )
  return (
    <>
      <AgentLaunchPicker
        model={model}
        entries={entries}
        agent={draft.agentId}
        value={selected && draftForEntry(selected)}
        draftScope={scope}
        triggerLabel={
          visibleAgents.find((agent) => agent.id === draft.agentId)?.label ?? draft.agentId
        }
        setupDisabled={!modern}
        launchDefaults={modern ? AgentLaunchDefaultsFields : undefined}
        draftForEntry={draftForEntry}
        onOpenChange={setMenuOpen}
        onCatalogOpen={setCatalogAgent}
        onPick={onPick}
      />
      {draft.agentId === THIRD_PARTY_CODEX &&
      model.state === 'settled' &&
      (!selected || !agentPickerDestinationReady(selected)) ? (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {t(
            'automations.codexProvider.chooseOnHost',
            'Choose an enabled Codex provider on the execution host.'
          )}
        </p>
      ) : null}
      {!modern ? (
        <AutomationSurfaceField
          draft={draft}
          settings={settings}
          supported={capabilities === null ? null : chatSupported}
          onDraftChange={onDraftChange}
        />
      ) : null}
      {showLegacyArguments ? (
        <AutomationExtraAgentArgsField
          draft={legacyDraft}
          onDraftChange={(update) =>
            onDraftChange((current) => {
              const supplemental = editsSupplementalArguments(current, modern)
              const visible = supplemental
                ? {
                    ...current,
                    extraAgentArgs:
                      current.launchArgumentsInput?.kind === 'supplemental'
                        ? current.launchArgumentsInput.value
                        : current.extraAgentArgs
                  }
                : legacyArgumentsDraft(current)
              const next = update(visible)
              if (next.extraAgentArgs === visible.extraAgentArgs) {
                return { ...current, reuseSession: next.reuseSession }
              }
              return {
                ...editAutomationLegacyDraft(current, next.extraAgentArgs, supplemental),
                reuseSession: next.reuseSession
              }
            })
          }
        />
      ) : modern && draftExtraAgentArgsNeedFreshSession({ ...draft, surface }) ? (
        <div className="mt-2 flex items-center justify-between gap-2">
          <p className="text-xs text-destructive">
            {t(
              'auto.components.automations.launchSettings.needsFreshSession',
              'Agent launch settings require a fresh session for every run.'
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="shrink-0"
            onClick={() => onDraftChange((current) => ({ ...current, reuseSession: false }))}
          >
            {t('auto.components.automations.extraAgentArgs.useFreshSessions', 'Use fresh sessions')}
          </Button>
        </div>
      ) : null}
    </>
  )
}
