/** Share CLI option syntax across agents that use the same executable. */
export function optionCatalogAgent<T extends string>(agent: T): T | 'claude' | 'codex' {
  return agent === 'claude-agent-teams' ? 'claude' : agent === 'codex-third-party' ? 'codex' : agent
}
