import { useId } from 'react'
import { MessageSquare } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { AutomationBotTarget } from '../../../../../shared/automations/automation-definition'
import type { Bot } from '../../../../../shared/bot-types'
import { AUTOMATION_EDITOR_SECTION_LABEL_CLASS, Field } from '../automation-page-parts'
import { botResultsPlace } from '../../../../../shared/automation-bot-target'
import {
  botResultsToChoice,
  botResultsToOf,
  type BotResultsToChoice
} from '../../../../../shared/automations/bot-automation-target-edit'
import { botTargetChatTitle } from './automation-bot-runs-in-chat'

type AutomationBotTargetFieldsProps = {
  target: AutomationBotTarget
  bot: Pick<Bot, 'name'> | null
  /** Shown after Runs in, which decides whether a run can pick its own agent. */
  agentField?: React.ReactNode
  onChange: (target: AutomationBotTarget) => void
}

const RUNS_IN_SAVED_CHAT = 'saved-chat'

/** Where a bot automation's runs happen and where their results go. */
export function AutomationBotTargetFields({
  target,
  bot,
  agentField,
  onChange
}: AutomationBotTargetFieldsProps): React.JSX.Element {
  const t = useTranslate()
  const botName = bot?.name ?? ''
  const chatLabel = t('automations.botTarget.chat', "{{name}}'s Chat", { name: botName })
  const choice = botResultsToChoice(target.resultsTo)
  const posted = typeof target.resultsTo === 'object' ? target.resultsTo : null
  const reactId = useId()
  const runsInLabel = t('automations.botTarget.runsIn', 'Runs in')
  const resultsToLabel = t('automations.botTarget.resultsTo', 'Send results to')
  return (
    <div className="flex flex-col gap-4">
      <Field labelClassName={AUTOMATION_EDITOR_SECTION_LABEL_CLASS} label={runsInLabel}>
        <Select
          value={target.chat ? RUNS_IN_SAVED_CHAT : target.runsIn}
          onValueChange={(next: AutomationBotTarget['runsIn'] | typeof RUNS_IN_SAVED_CHAT) => {
            if (next !== RUNS_IN_SAVED_CHAT) {
              // A run in a chat stays on that chat's agent, so its own agent goes.
              const { agentSetup, ...rest } = target
              onChange({
                ...rest,
                runsIn: next,
                chat: undefined,
                ...(next === 'new' && agentSetup ? { agentSetup } : {})
              })
            }
          }}
        >
          <SelectTrigger aria-label={runsInLabel} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" side="bottom" align="start" sideOffset={4}>
            <SelectItem value="new">
              {t('automations.botTarget.runsInNew', 'A new conversation each time')}
            </SelectItem>
            <SelectItem value="chat">{chatLabel}</SelectItem>
            {/* A chat named with --runs-in chat:<id>; only the CLI picks one, so it is offered only once saved. */}
            {target.chat ? (
              <SelectItem value={RUNS_IN_SAVED_CHAT}>{botTargetChatTitle(target.chat)}</SelectItem>
            ) : null}
          </SelectContent>
        </Select>
      </Field>
      {agentField}
      <Field labelClassName={AUTOMATION_EDITOR_SECTION_LABEL_CLASS} label={resultsToLabel}>
        <Select
          value={choice}
          onValueChange={(next: BotResultsToChoice) =>
            onChange({ ...target, resultsTo: botResultsToOf(next) })
          }
        >
          <SelectTrigger aria-label={resultsToLabel} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper" side="bottom" align="start" sideOffset={4}>
            <SelectItem value="chat">
              <MessageSquare className="size-3.5" />
              {chatLabel}
            </SelectItem>
            {posted || choice === 'thread' ? (
              <SelectItem value={choice} disabled>
                {posted
                  ? botResultsPlace(posted)
                  : t('automations.botTarget.resultsToThread', "The event's thread")}
              </SelectItem>
            ) : null}
            {/* CLI-saved --results-to owner; offered only once saved, with no new desktop picker. */}
            {target.resultsTo === 'owner' ? (
              <SelectItem value="owner">{botResultsPlace('owner')}</SelectItem>
            ) : null}
            <SelectItem value="none">
              {t('automations.botTarget.resultsToNone', 'Nowhere')}
            </SelectItem>
          </SelectContent>
        </Select>
        {/* A run in the Chat itself already left its result there for the bot. */}
        {choice === 'chat' && target.runsIn === 'new' ? (
          <div className="mt-1 flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <label htmlFor={reactId} className="text-sm">
                {t('automations.botTarget.letBotReact', 'Let {{name}} react', {
                  name: botName
                })}
              </label>
              <p className="text-xs text-muted-foreground">
                {t(
                  'automations.botTarget.letBotReactHelp',
                  'Each result starts a turn so {{name}} can act on it.',
                  { name: botName }
                )}
              </p>
            </div>
            <Switch
              id={reactId}
              checked={target.letBotReact === true}
              onCheckedChange={(letBotReact) => onChange({ ...target, letBotReact })}
            />
          </div>
        ) : null}
      </Field>
    </div>
  )
}
