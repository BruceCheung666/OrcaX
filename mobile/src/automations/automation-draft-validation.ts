import { THIRD_PARTY_CODEX } from '../../../src/shared/agent-launch/catalog/agent-destination'
import { isCodexProviderId } from '../../../src/shared/agent-accounts/codex/codex-providers'
import { providerUnavailableMessage } from '../agents/mobile-codex-providers'
import { translate } from '../i18n/mobile-i18n'
import { assertAutomationExtraAgentArgs } from '../../../src/shared/automations/launch/automation-extra-agent-args-record'
import { isTuiAgent } from '../../../src/shared/agent-launch/catalog/tui-agent-config'
import type { MobileAutomation } from './automation-reply-schema'
import { acceptsAutomationDraftSchedule } from '../../../src/shared/automations/scheduling/automation-schedule-input-gate'
import { isValidAutomationSchedule } from '../../../src/shared/automations/scheduling/automation-schedule-parsing'
import { MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS } from '../../../src/shared/automations/launch/automation-precheck'
import type { AutomationDraft } from './automation-draft'

// The host checks arguments for an agent or surface this build doesn't know.
export function assertKnownExtraAgentArgs(draft: AutomationDraft): void {
  const { agentId, surface } = draft
  if (
    isTuiAgent(agentId) &&
    (surface === undefined || surface === 'chat' || surface === 'terminal')
  ) {
    assertAutomationExtraAgentArgs({ ...draft, agentId, surface })
  }
}

export function validateAutomationDraft(
  draft: AutomationDraft,
  step: number,
  saved?: MobileAutomation
): string | null {
  if (!draft.name.trim() || !draft.prompt.trim() || !draft.agentId) {
    return translate(
      'automations.mobile.addANameInstructionsAndAnAgent',
      'Add a name, instructions and an agent.'
    )
  }
  if (draft.agentId === THIRD_PARTY_CODEX && !isCodexProviderId(draft.codexProviderId)) {
    return providerUnavailableMessage()
  }
  if (draft.workspaceMode === 'existing' && !draft.workspaceId) {
    return translate(
      'automations.mobile.chooseAnExistingWorkspace',
      'Choose an existing workspace.'
    )
  }
  if (
    !saved ||
    draft.agentId !== saved.agentId ||
    draft.codexProviderId !== saved.codexProviderId ||
    draft.extraAgentArgs !== (saved.extraAgentArgs ?? '') ||
    draft.reuseSession !== (saved.reuseSession ?? false)
  ) {
    try {
      assertKnownExtraAgentArgs(draft)
    } catch (failure) {
      return failure instanceof Error
        ? failure.message
        : translate(
            'automations.mobile.checkTheExtraAgentArguments',
            'Check the extra agent arguments.'
          )
    }
  }
  if (step < 2) {
    return null
  }
  if (
    !acceptsAutomationDraftSchedule({
      customSchedule: draft.rrule,
      savedRrule: saved?.rrule ?? null,
      validate: isValidAutomationSchedule
    })
  ) {
    return translate(
      'automations.mobile.enterAValidCronOrRRULESchedule',
      'Enter a valid cron or RRULE schedule.'
    )
  }
  if (draft.timezone !== saved?.timezone) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: draft.timezone }).format()
    } catch {
      return translate(
        'automations.mobile.enterAValidTimeZoneSuchAsAmericaLosAngeles',
        'Enter a valid time zone, such as America/Los_Angeles.'
      )
    }
  }
  if (
    draft.grace !== String(saved?.missedRunGraceMinutes) &&
    (!draft.grace.trim() || !Number.isInteger(Number(draft.grace)) || Number(draft.grace) < 0)
  ) {
    return translate(
      'automations.mobile.missedRunGraceMustBeZeroOrAPositiveNumberOfMinutes',
      'Missed-run grace must be zero or a positive number of minutes.'
    )
  }
  if (
    (draft.precheckCommand !== (saved?.precheck?.command ?? '') ||
      draft.precheckTimeout !== String(saved?.precheck?.timeoutSeconds ?? 60)) &&
    draft.precheckCommand.trim() &&
    (!Number.isInteger(Number(draft.precheckTimeout)) ||
      Number(draft.precheckTimeout) < 1 ||
      Number(draft.precheckTimeout) > MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS)
  ) {
    return translate(
      'automations.mobile.precheckTimeoutRange',
      'Precheck timeout must be between 1 and {{maximum}} seconds.',
      { maximum: MAX_AUTOMATION_PRECHECK_TIMEOUT_SECONDS }
    )
  }
  return null
}
