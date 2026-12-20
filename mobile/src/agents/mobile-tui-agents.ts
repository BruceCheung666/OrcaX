import type { CodexProvidersSettings } from '../../../src/shared/agent-accounts/codex/codex-providers'
import { mobileDestinationLabel } from './mobile-codex-providers'
import type { TuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent-config'
import { TUI_AGENT_DISPLAY_NAMES } from '../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import { TUI_AGENT_FAVICON_DOMAINS } from '../../../src/shared/agent-launch/catalog/tui-agent-favicon-domains'
import { isTuiAgentEnabled } from '../../../src/shared/agent-launch/catalog/tui-agent-selection'

// Reuse the shared registry; Metro cannot load renderer ?url icons, so the phone draws favicons.

const MOBILE_TUI_AGENT_LABELS: Record<TuiAgent, string> = TUI_AGENT_DISPLAY_NAMES

// Desktop draws these agents with built-in icons; the phone has only favicons for them.
export const MOBILE_TUI_AGENT_FAVICON_DOMAINS: Partial<Record<TuiAgent, string>> = {
  ...TUI_AGENT_FAVICON_DOMAINS,
  openclaude: 'openclaude.gitlawb.com',
  copilot: 'github.com',
  opencode: 'opencode.ai',
  dsh: 'deepseek.com',
  omp: 'omp.sh',
  kilo: 'kilo.ai',
  droid: 'factory.ai'
}

/** A newer host's agent reads by its id until this build knows its name. */
export function mobileTuiAgentLabel(
  agent: string,
  codexProviderId?: string,
  settings?: CodexProvidersSettings
): string {
  return mobileDestinationLabel(
    agent,
    isTuiAgent(agent) ? MOBILE_TUI_AGENT_LABELS[agent] : agent,
    codexProviderId,
    settings
  )
}

function asDisabledList(disabled: unknown): Iterable<unknown> | null {
  return Array.isArray(disabled) ? disabled : null
}

export function isMobileTuiAgentEnabled(agent: TuiAgent, disabled?: unknown): boolean {
  return isTuiAgentEnabled(agent, asDisabledList(disabled))
}
