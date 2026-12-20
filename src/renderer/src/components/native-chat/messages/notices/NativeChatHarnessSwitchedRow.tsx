import { useContext } from 'react'
import { ArrowRight } from 'lucide-react'
import { BotChatSwitchScopeContext } from '@/components/bots/bot-chat-switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { isTuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import type { NativeChatNoticeLook } from '../../../../../../shared/native-chat/transcript/notices/native-chat-notice'
import { NativeChatDividerRow } from '../../NativeChatDividerRow'
import { useNativeChatCodexProviderNames } from '../../native-chat-codex-provider-names'

type HarnessSwitchedLook = Extract<NativeChatNoticeLook, { kind: 'harness-switched' }> & {
  fromCodexProviderId?: string
  toCodexProviderId?: string
}

function HarnessBadge({
  agent,
  label,
  strong
}: {
  agent: string
  label: string
  strong?: boolean
}): React.JSX.Element {
  return (
    <span
      className={
        strong
          ? 'inline-flex min-w-0 items-center gap-1 font-medium text-chat-foreground'
          : 'inline-flex min-w-0 items-center gap-1'
      }
    >
      {isTuiAgent(agent) ? <AgentVariantIcon agent={agent} size={12} /> : null}
      <span className="truncate" title={label}>
        {label}
      </span>
    </span>
  )
}

/** A quiet inline divider showing where the chat switched from one harness to another. */
export function NativeChatHarnessSwitchedRow({
  look
}: {
  look: HarnessSwitchedLook
}): React.JSX.Element {
  const t = useTranslate()
  // A bot's chat other than its Home Chat: the switch left the bot's default alone.
  const botScope = useContext(BotChatSwitchScopeContext)
  const providerNames = useNativeChatCodexProviderNames()
  const fromLabel = structuredAgentLabel(look.fromAgent, look.fromCodexProviderId, providerNames)
  const toLabel = structuredAgentLabel(look.toAgent, look.toCodexProviderId, providerNames)
  const label = t(
    'components.native-chat.notices.harnessSwitched',
    'Switched from {{from}} to {{to}}',
    { from: fromLabel, to: toLabel }
  )
  const thisChatOnly = botScope ? t('bots.chatAgentSwitch.thisChatOnly', 'This chat only') : null
  const badges = (
    <span
      data-native-chat-harness-switched="true"
      // Focusable when it has a tooltip, so keyboard users can read it too.
      tabIndex={botScope ? 0 : undefined}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <HarnessBadge agent={look.fromAgent} label={fromLabel} />
      <ArrowRight aria-hidden="true" className="size-3 shrink-0 opacity-60" />
      <HarnessBadge agent={look.toAgent} label={toLabel} strong />
      {thisChatOnly ? <span>· {thisChatOnly}</span> : null}
    </span>
  )
  return (
    <NativeChatDividerRow label={thisChatOnly ? `${label} · ${thisChatOnly}` : label}>
      {botScope ? (
        <Tooltip>
          <TooltipTrigger asChild>{badges}</TooltipTrigger>
          <TooltipContent side="top">
            {t(
              'bots.chatAgentSwitch.defaultStays',
              '{{name}}’s default stays {{agent}}. Switch in Home Chat to change it.',
              { name: botScope.botName, agent: structuredAgentLabel(botScope.defaultAgent) }
            )}
          </TooltipContent>
        </Tooltip>
      ) : (
        badges
      )}
    </NativeChatDividerRow>
  )
}
