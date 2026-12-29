const fields = {
  AZURE_DEVOPS: ['API_BASE_URL', 'TOKEN', 'PAT', 'ACCESS_TOKEN', 'USERNAME'],
  BITBUCKET: ['API_BASE_URL', 'ACCESS_TOKEN', 'EMAIL', 'API_TOKEN'],
  GITEA: ['API_BASE_URL', 'TOKEN']
} as const

// Never pair a new endpoint with a token inherited from an older installation.
export function integrationEnvValue<Provider extends keyof typeof fields>(
  provider: Provider,
  field: (typeof fields)[Provider][number],
  env: NodeJS.ProcessEnv = process.env
): string | null {
  const prefix = fields[provider].some((key) => env[`ORCAX_${provider}_${key}`] !== undefined)
    ? 'ORCAX'
    : 'ORCA'
  return env[`${prefix}_${provider}_${field}`]?.trim() || null
}
