export const workerCodexMessages = {
  unsupported: 'Update OrcaX on the execution host to start a Third-party Codex worker.',
  missing: 'Choose an enabled Codex provider or set a default on the execution host.',
  selector: 'Select an enabled Codex provider by ID or unique name on the execution host.',
  mismatch: 'This worker requires its original Codex provider on the same execution host.',
  invalidAgent:
    '--codex-provider requires --agent codex-third-party and cannot be used with --terminal.',
  model: 'Choose a model offered by the selected Codex provider.',
  effort: 'Choose a reasoning effort supported by this Codex provider and model.',
  missingTerminal:
    'Keep ORCA_TERMINAL_HANDLE in the Codex shell_environment_policy and relaunch the same agent and provider from OrcaX.',
  signIn: 'Check the Third-party Codex provider credentials on the execution host.',
  unverified: 'The execution host did not confirm the requested Codex provider.',
  sourceChanged: 'The worker conversation no longer matches its recorded provider.',
  listSummary:
    'List enabled Third-party Codex providers and their default models on the worker host',
  defaultLabel: 'default',
  agentHelp:
    '--agent takes an Orca agent id enabled on the worker server, such as claude, codex, codex-third-party, copilot, cursor, antigravity, dsh, muse, zcode, opencode, or opencode2.',
  providerHelp:
    'Use --agent codex-third-party --codex-provider <id-or-unique-name> for a configured provider. Run orca orchestration codex-providers with the same --on to list providers. A new worker with no selector uses the execution host’s default. A retry requires its original host and provider. Omit --codex-provider for official codex.',
  modelHelp:
    'Third-party Codex uses the provider’s model unless --model selects another configured model. --effort must be supported by that model.'
}
