import type { TextGenerationFailureCode } from '../../../../src/shared/text-generation/text-generation-failure-copy'
import { translate } from '../../i18n/mobile-i18n'

// Merged into the text-generation copy table, which is at its size budget.
export const TEXT_GENERATION_HOST_FAILURE_COPY = {
  codexProviderUnavailable: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderUnavailable',
      'Choose an enabled Third-party Codex provider on the execution host.',
      values
    ),
  codexProviderWrongHost: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderWrongHost',
      'This Codex provider belongs to another host. Choose a provider for this repository.',
      values
    ),
  codexProviderArguments: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderArguments',
      'For Third-party Codex, use only the model, reasoning effort and service tier options.',
      values
    ),
  codexProviderDirectLaunch: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderDirectLaunch',
      'Third-party Codex requires a direct launch on a host with provider support.',
      values
    ),
  codexProviderLaunchFailed: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderLaunchFailed',
      'Third-party Codex could not start. Check the provider and its API key on the execution host.',
      values
    ),
  codexProviderOptions: (values) =>
    translate(
      'sourceControl.textGenerationFailure.codexProviderOptions',
      'The selected model or options are unavailable for this Codex provider.',
      values
    ),
  agentAccountPrepareFailed: (values) =>
    translate(
      'sourceControl.textGenerationFailure.agentAccountPrepareFailed',
      'Failed to prepare the selected agent account for commit message generation.',
      values
    ),
  branchNameEmptyAfterSanitization: (values) =>
    translate(
      'sourceControl.textGenerationFailure.branchNameEmptyAfterSanitization',
      'Generated branch name was empty after sanitization.',
      values
    ),
  dictationReturnedNoText: (values) =>
    translate(
      'sourceControl.textGenerationFailure.dictationReturnedNoText',
      '{{agent}} returned no text.',
      values
    )
} satisfies Partial<
  Record<TextGenerationFailureCode, (values: Record<string, string | number>) => string>
>
