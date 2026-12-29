import { THIRD_PARTY_CODEX } from '#shared/agent-launch/catalog/agent-destination'
import type {
  StructuredAgentDefinition,
  DirectoryAccountAgentDefinition
} from '../../../native-chat/agent-session-wire/providers/structured-agent-definition'
import { CODEX_STRUCTURED_HANDLE_NAMESPACE } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { isCodexTurnOptionKey } from '../turns/codex-turn-option-keys'
import { managedAgentCli } from '../../../managed-agent-cli/managed-agent-cli-registry'

const shared = {
  handleTransport: CODEX_STRUCTURED_HANDLE_NAMESPACE.transport,
  managedRuntime: () => managedAgentCli('codex').available(),
  // A resumed thread keeps the developer instructions it started with until a compaction.
  instructionsEachStart: false,
  // By default a finished subagent's result waits in the lead's mailbox without starting a turn.
  wakesOnBackgroundExit: 'none',
  capabilities: {
    // A thread with legacy, unpaginated history narrows this to unsupported once it runs.
    rewind: true,
    fork: 'checkpoint',
    compact: true,
    mcpServers: true,
    // A goal change at rest starts the agent first.
    threadGoal: true,
    contextUsage: true,
    imagePrompts: true,
    steering: 'inject',
    // Approval and sandbox policy ride on the thread; the app-server enforces them.
    approvalEnforcement: 'provider'
  },
  restingOptions: {
    acceptsKey: isCodexTurnOptionKey,
    // No built-in list: the client fills the current model from its own unknown-model defaults.
    fallbackModels: () => null,
    // A running child answers only the effort its thread reported, never the model's default.
    effortDefaultsToModel: false
  }
} satisfies Omit<StructuredAgentDefinition, 'agent' | 'accountHomeVariable' | 'accountLocatorKind'>

export const CODEX_STRUCTURED_AGENT: DirectoryAccountAgentDefinition = {
  ...shared,
  agent: 'codex',
  accountHomeVariable: 'CODEX_HOME'
}

export const THIRD_PARTY_CODEX_STRUCTURED_AGENT: StructuredAgentDefinition = {
  ...shared,
  agent: THIRD_PARTY_CODEX,
  accountLocatorKind: THIRD_PARTY_CODEX
}
