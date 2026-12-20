import { createHash } from 'node:crypto'
import { readdir, readlink, stat, symlink, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { CodexProviderError } from '../../../shared/agent-accounts/codex/codex-provider-errors'
import type { CodexProvider } from '../../../shared/agent-accounts/codex/codex-providers'
import { getAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isDefinitiveAbsence } from '../../../shared/errors/definitive-filesystem-absence'
import { normalizeRuntimePathForLocalPlatform } from '../../../shared/file-access/cross-platform-path'
import { publishPrivateConfig } from '../../mcp-servers/agent-configs/private-config-publication'
import { runExclusivelyForCodexTrustConfig } from '../trust/toml/codex-trust-config-mutation-queue'
import {
  codexProviderHome,
  ensurePrivateDirectory,
  ensureProviderDirectory,
  providerEntry,
  readProviderFile
} from './codex-provider-paths'

const MAX_INSTRUCTIONS = 1024 * 1024
const SHARED_MARK = '<!-- OrcaX shared AGENTS.md '

function sharedInstructions(text: string): string {
  return `${SHARED_MARK}${createHash('sha256').update(text).digest('hex')} -->\n${text}`
}

async function prepareInstructions(
  home: string,
  personal: string,
  enabled: boolean
): Promise<void> {
  const target = join(home, 'AGENTS.md')
  const existing =
    (await readProviderFile(target, MAX_INSTRUCTIONS + 256))?.toString('utf8') ?? null
  if (existing !== null && !existing.startsWith(SHARED_MARK) && !enabled) {
    return
  }
  if (
    existing !== null &&
    existing !== sharedInstructions(existing.slice(existing.indexOf('\n') + 1))
  ) {
    throw new CodexProviderError('instructionsConflict')
  }
  const source = enabled
    ? await readProviderFile(join(personal, '.codex', 'AGENTS.md'), MAX_INSTRUCTIONS)
    : null
  const next = source ? sharedInstructions(source.toString('utf8')) : null
  if (existing === next) {
    return
  }
  const updated = await publishPrivateConfig(target, existing, next)
  if (!updated) {
    throw new CodexProviderError('instructionsChanged')
  }
}

async function availableDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory()
  } catch (error) {
    if (isDefinitiveAbsence(error)) {
      return false
    }
    throw error
  }
}

async function prepareSkills(userHome: string, personal: string, enabled: boolean): Promise<void> {
  const agents = join(userHome, '.agents')
  const skills = join(agents, 'skills')
  await ensurePrivateDirectory(agents)
  await ensurePrivateDirectory(skills)
  const sources = ['agents', 'codex']
  if ((await readdir(skills)).some((name) => !sources.includes(name))) {
    throw new CodexProviderError('unexpectedSkills')
  }
  for (const name of sources) {
    const target = join(skills, name)
    const source = join(personal, `.${name}`, 'skills')
    const existing = await providerEntry(target)
    if (
      existing &&
      (!existing.isSymbolicLink() ||
        normalizeRuntimePathForLocalPlatform(
          resolve(skills, await readlink(target)),
          process.platform
        ) !== normalizeRuntimePathForLocalPlatform(source, process.platform))
    ) {
      throw new CodexProviderError('unsafeSkills')
    }
    if (enabled && (await availableDirectory(source))) {
      if (!existing) {
        await symlink(source, target, process.platform === 'win32' ? 'junction' : 'dir')
      }
    } else if (existing) {
      await unlink(target)
    }
  }
}

// Withdraw an existing share on opt-out even if the provider never launches again.
export async function withdrawProviderSharing(
  previous: CodexProvider,
  next?: CodexProvider
): Promise<void> {
  const instructions = previous.shareInstructions && !(next?.enabled && next.shareInstructions)
  const skills = previous.shareSkills && !(next?.enabled && next.shareSkills)
  if ((!instructions && !skills) || !(await providerEntry(codexProviderHome(previous.id)))) {
    return
  }
  const home = await ensureProviderDirectory(previous.id, 'home')
  const personal = getAppEnvironment().getPath('home')
  await runExclusivelyForCodexTrustConfig(join(home, 'config.toml'), async () => {
    if (instructions) {
      await prepareInstructions(home, personal, false)
    }
    if (skills) {
      const userHome = join(home, '.user')
      await ensurePrivateDirectory(userHome)
      await prepareSkills(userHome, personal, false)
    }
  })
}

// Codex discovers ~/.agents/skills independently of CODEX_HOME, including for folder workspaces.
export async function prepareProviderSharing(
  home: string,
  provider: CodexProvider
): Promise<string> {
  const userHome = join(home, '.user')
  const personal = getAppEnvironment().getPath('home')
  await ensurePrivateDirectory(userHome)
  await prepareInstructions(home, personal, provider.shareInstructions === true)
  await prepareSkills(userHome, personal, provider.shareSkills === true)
  return userHome
}
