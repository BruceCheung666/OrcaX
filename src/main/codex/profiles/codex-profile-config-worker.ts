import { join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import {
  CODEX_PROFILE_SECRET_PREFIX,
  codexProfileProvider,
  type CodexProfile
} from '../../../shared/agent-accounts/codex/codex-profiles'
import {
  readRawTomlConfig,
  writeTomlConfigAtomically
} from '../configuration/toml/config-toml-atomic-write'
import type { CodexHookAnswer } from '../trust/hooks/codex-hook-trust-derivation'
import { isolatedCodexProfileHooks } from './codex-profile-hooks'

export type CodexProfileConfigRequest = {
  home: string
  profile: CodexProfile
  alias: string
  hookAnswer?: CodexHookAnswer | null
}

export function writeCodexProfileConfig({
  home,
  profile,
  alias,
  hookAnswer
}: CodexProfileConfigRequest): void {
  const hooks = hookAnswer === undefined ? undefined : isolatedCodexProfileHooks(home, hookAnswer)
  const path = join(home, 'config.toml')
  const previous = readRawTomlConfig(path)
  const prior = previous ? parse(previous) : {}
  const provider = codexProfileProvider(profile.id)
  const config = stringify({
    model: profile.model,
    model_provider: provider,
    cli_auth_credentials_store: 'file',
    model_providers: {
      [provider]: {
        name: profile.name,
        base_url: profile.baseUrl,
        wire_api: 'responses',
        env_key: alias,
        requires_openai_auth: false
      }
    },
    shell_environment_policy: {
      exclude: [
        `${CODEX_PROFILE_SECRET_PREFIX}*`,
        profile.apiKeyEnv,
        'OPENAI_*',
        'CHATGPT_*',
        'CODEX_API_KEY'
      ]
    },
    ...(prior.projects ? { projects: prior.projects } : {}),
    ...(prior.notice ? { notice: prior.notice } : {}),
    ...(hooks ? { hooks: { state: hooks.state } } : {})
  })
  if (
    config !== previous &&
    !writeTomlConfigAtomically(path, config, previous, { backup: false, refuseWslTarget: true })
  ) {
    throw new Error('Codex profile changed during launch. Try again.')
  }
  if (hooks) {
    hooks.publish()
  } else {
    const hookFile = join(home, 'hooks.json')
    const old = readRawTomlConfig(hookFile)
    if (old !== null && old !== '{"hooks":{}}') {
      if (!writeTomlConfigAtomically(hookFile, '{"hooks":{}}', old, { backup: false })) {
        throw new Error('Codex hooks changed during launch.')
      }
    }
  }
}
