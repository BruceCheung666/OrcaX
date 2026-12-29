import type { TextGenerationFailureCode } from '../../text-generation/text-generation-failure-copy'
import { listCommitMessageAgentCapabilities } from './generation/commit-message-agent-spec'
import type { AiTextOperation } from './settings/source-control-ai-settings-types'

export const COMMAND_TEMPLATE_EMPTY = {
  commitMessage: 'commandTemplateEmptyCommitMessage',
  pullRequest: 'commandTemplateEmptyPullRequest',
  branchName: 'commandTemplateEmptyBranchName',
  conversationName: 'commandTemplateEmptyChatName',
  dictationCleanup: 'commandTemplateEmptyDictationCleanup'
} as const satisfies Record<AiTextOperation, TextGenerationFailureCode>

export const AGENT_CANNOT_GENERATE = {
  commitMessage: 'agentCannotGenerateCommitMessage',
  pullRequest: 'agentCannotGeneratePullRequest',
  branchName: 'agentCannotGenerateBranchName',
  conversationName: 'agentCannotGenerateChatName',
  dictationCleanup: 'agentCannotGenerateDictationCleanup'
} as const satisfies Record<AiTextOperation, TextGenerationFailureCode>

// Each failure names the settings page where the action's agent is chosen.
export const AGENT_UNSUPPORTED = {
  commitMessage: 'sourceControlAgentUnsupported',
  pullRequest: 'sourceControlAgentUnsupported',
  branchName: 'sourceControlAgentUnsupported',
  conversationName: 'chatNameAgentUnsupported',
  dictationCleanup: 'dictationCleanupAgentUnsupported'
} as const satisfies Record<AiTextOperation, TextGenerationFailureCode>

export const CUSTOM_COMMAND_EMPTY = {
  commitMessage: 'sourceControlCustomCommandEmpty',
  pullRequest: 'sourceControlCustomCommandEmpty',
  branchName: 'sourceControlCustomCommandEmpty',
  conversationName: 'chatNameCustomCommandEmpty',
  // The custom command is set under Source Control AI for every action that isn't a chat name.
  dictationCleanup: 'sourceControlCustomCommandEmpty'
} as const satisfies Record<AiTextOperation, TextGenerationFailureCode>

export function supportedAgentLabels(operation: AiTextOperation): string {
  return listCommitMessageAgentCapabilities(operation)
    .map((capability) => capability.label)
    .join(', ')
}
