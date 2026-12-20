import type { OrcaRuntimeService } from '../../../orca-runtime'
import type { AcpLaunchSpec, ManagedCopySettings } from '../../../../acp/launch/acp-launch-contract'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export function managedRuntimeUpdatePolicy(
  runtime: OrcaRuntimeService,
  agent: TuiAgent,
  spec?: AcpLaunchSpec
) {
  const allows = (
    settings: ManagedCopySettings &
      Partial<Pick<GlobalSettings, 'disabledTuiAgents' | 'codexProviders'>>
  ): boolean =>
    (isTuiAgentEnabled(agent, settings.disabledTuiAgents) ||
      (agent === 'codex' &&
        Boolean(settings.codexProviders?.some((p) => p.enabled)) &&
        isTuiAgentEnabled('codex-third-party', settings.disabledTuiAgents))) &&
    spec?.managedRuntimeUpdatesAllowed?.(settings) !== false
  return {
    updatesEnabled: () => allows(runtime.requireStore().getSettings()),
    watchUpdatesEnabled: (onDisabled: () => void) =>
      runtime.requireStore().onSettingsChanged?.((_updates, settings) => {
        if (!allows(settings)) {
          onDisabled()
        }
      }) ?? (() => undefined)
  }
}
