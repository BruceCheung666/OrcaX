import { getStructuredAgentSessionHost } from '../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { AgentSessionRecord } from '../../../shared/agent-session/lifecycle/agent-session-record'
import { THIRD_PARTY_CODEX } from '../../../shared/agent-launch/catalog/agent-destination'
import { errnoCodeOrUnknown } from '../../../shared/errors/errno-code'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { discoverSkills } from '../discovery/skill-native-discovery'
import type { SkillProviderRootOverrides } from '../providers/skill-provider-destinations'
import type { LibraryEntry } from '../../../shared/skills/library/skill-library'
import type { DiscoveredSkill, SkillDiscoveryResult } from '../../../shared/skills/discovery/skills'
import { isNativeChatSkillForAgent } from '../../../shared/native-chat/input/commands/native-chat-skill-visibility'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { NativeChatSkillRoot } from '../../native-chat/native-chat-skill-roots'
import { NATIVE_CHAT_VISUALS_SKILL_NAME } from '../../native-chat/conversation-files/native-chat-visuals-skill-location'
import { acpLaunchSpecFor } from '../../acp/launch/acp-launch-registry'
import { libraryDirectory, readLibrary } from './library-store'
import { scopeTarget } from './library-scope'
import { copyVerifiedSkill } from './library-import'
import { codexProviderSkills } from './library-codex-providers'

type SessionSnapshot = {
  workspaceId: string
  agent: string
  codexProviderId?: string
  skills: DiscoveredSkill[]
}
const running = new WeakMap<RuntimeStore, Map<string, SessionSnapshot>>()

// OpenCode keeps using disk discovery after launch. Its picker must see the same root as the process.
function rememberSessionSkills(
  store: RuntimeStore,
  record: AgentSessionRecord,
  skills: DiscoveredSkill[]
): void {
  const sessions = running.get(store) ?? new Map<string, SessionSnapshot>()
  const host = getStructuredAgentSessionHost()
  for (const key of sessions.keys()) {
    if (!host?.agentRunning(key)) {
      sessions.delete(key)
    }
  }
  sessions.set(record.sessionId, {
    workspaceId: record.location.workspaceId,
    agent: record.provider,
    codexProviderId: record.codexProviderId,
    skills
  })
  running.set(store, sessions)
}

export async function sessionLibraryRoot(
  store: RuntimeStore,
  record: AgentSessionRecord,
  launch: boolean,
  providers: () => Promise<SkillProviderRootOverrides>
): Promise<NativeChatSkillRoot | null> {
  if (launch) {
    running.get(store)?.delete(record.sessionId)
  }
  const snapshot = await libraryChatSkills(
    store,
    record.location.workspaceId,
    record.provider,
    async (cwd) =>
      discoverSkills({
        cwd,
        repos: [],
        providerRootOverrides: await providers()
      }),
    record.codexProviderId
  )
  if (launch && snapshot) {
    rememberSessionSkills(store, record, snapshot.skills)
  }
  return snapshot?.root ?? null
}

export async function pickerLibrarySkills(
  store: RuntimeStore,
  workspaceId: string,
  agent: string,
  discovered: SkillDiscoveryResult,
  sessionId?: string
): Promise<DiscoveredSkill[]> {
  const host = getStructuredAgentSessionHost()
  const record = sessionId ? host?.deps.store.getRecord(sessionId) : undefined
  const matches = record?.provider === agent && record.location.workspaceId === workspaceId
  if (sessionId && matches && host?.agentRunning(sessionId)) {
    const snapshot = running.get(store)?.get(sessionId)
    return snapshot?.agent === agent &&
      snapshot.workspaceId === workspaceId &&
      snapshot.codexProviderId === record.codexProviderId
      ? snapshot.skills
      : []
  }
  const snapshot = await libraryChatSkills(
    store,
    workspaceId,
    agent,
    async () => discovered,
    matches ? record.codexProviderId : undefined
  )
  return snapshot?.skills ?? []
}

const lifetime = `${process.pid}-${randomUUID()}`
const prepared = new Map<string, Promise<NativeChatSkillRoot>>()

async function clearRetiredViews(directory: string): Promise<void> {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const match = /^(\d+)-[0-9a-f-]{36}$/.exec(item.name)
    if (!item.isDirectory() || !match || item.name === lifetime) {
      continue
    }
    try {
      process.kill(Number(match[1]), 0)
    } catch (error) {
      if (errnoCodeOrUnknown(error) === 'ESRCH') {
        await rm(join(directory, item.name), { recursive: true, force: true })
      }
    }
  }
}

async function publishView(
  root: string,
  pluginDir: string,
  claude: boolean,
  entries: LibraryEntry[]
): Promise<NativeChatSkillRoot> {
  const views = join(root, 'views')
  const parent = join(views, lifetime)
  const created = await mkdir(parent, { recursive: true, mode: 0o700 })
  if (created) {
    void clearRetiredViews(views).catch(() => undefined)
  }
  const staged = await mkdtemp(join(parent, 'stage-'))
  const suffix = claude ? join('.claude', 'skills') : 'skills'
  try {
    const skills = join(staged, suffix)
    await mkdir(skills, { recursive: true, mode: 0o700 })
    for (const entry of entries) {
      await copyVerifiedSkill(
        join(root, 'objects', entry.revision),
        join(skills, entry.name),
        entry.digest
      )
    }
    await rename(staged, pluginDir)
    return { pluginDir, skillsRoot: join(pluginDir, suffix) }
  } finally {
    await rm(staged, { recursive: true, force: true })
  }
}

function librarySkillRoot(
  root: string,
  workspace: string,
  agent: string,
  entries: LibraryEntry[]
): Promise<NativeChatSkillRoot> {
  const key = createHash('sha256')
    .update(JSON.stringify([workspace, agent, entries.map((entry) => entry.revision)]))
    .digest('hex')
  const path = join(root, 'views', lifetime, key)
  const current = prepared.get(path)
  if (current) {
    return current
  }
  const promise = publishView(root, path, agent === 'claude', entries).catch((error) => {
    prepared.delete(path)
    throw error
  })
  prepared.set(path, promise)
  return promise
}

export async function libraryChatSkills(
  store: RuntimeStore,
  workspaceId: string,
  agent: string,
  discover: (cwd: string) => Promise<SkillDiscoveryResult>,
  codexProviderId?: string
): Promise<{ root: NativeChatSkillRoot; skills: DiscoveredSkill[] } | null> {
  if (
    !store.getProfileStorageDirectory ||
    (!['codex', 'codex-third-party', 'claude', 'pi'].includes(agent) &&
      !acpLaunchSpecFor(agent)?.skillRoots)
  ) {
    return null
  }
  const directory = libraryDirectory(store)
  const state = await readLibrary(directory)
  if (!state.entries.length) {
    return null
  }
  const target = scopeTarget(store, { kind: 'workspace', workspaceId })
  if (!target.workspace || !target.cwd) {
    return null
  }
  const selection = state.workspaces[target.workspace]
  if (!selection?.length) {
    return null
  }
  const settings = store.getSettings()
  const [native, provider] = await Promise.all([
    discover(target.cwd),
    agent === THIRD_PARTY_CODEX && codexProviderId
      ? codexProviderSkills(settings, { id: codexProviderId })
      : undefined
  ])
  const taken = new Set(
    native.skills
      .filter((skill) => skill.installed && isNativeChatSkillForAgent(agent, skill, native))
      .map((skill) => skill.name.toLowerCase())
  )
  for (const skill of provider?.skills ?? []) {
    taken.add(skill.name.toLowerCase())
  }
  if (settings.nativeChatInlineVisuals !== false) {
    taken.add(NATIVE_CHAT_VISUALS_SKILL_NAME)
  }
  const entries = state.entries.filter(
    (entry) => selection.includes(entry.id) && !taken.has(entry.name)
  )
  if (!entries.length) {
    return null
  }
  const root = await librarySkillRoot(directory, target.workspace, agent, entries)
  return {
    root,
    skills: entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      description: entry.description,
      providers: [],
      sourceKind: 'library',
      sourceLabel: 'OrcaX',
      rootPath: root.skillsRoot,
      directoryPath: join(root.skillsRoot, entry.name),
      skillFilePath: join(root.skillsRoot, entry.name, 'SKILL.md'),
      installed: true,
      updatedAt: null
    }))
  }
}
