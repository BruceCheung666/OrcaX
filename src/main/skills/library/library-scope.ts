import { join } from 'node:path'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import { isRepoOnCatalogHost } from '../../../shared/execution-host/execution-host'
import {
  normalizeWorkspaceSessionKeyToWorkspaceId,
  parseWorkspaceKey
} from '../../../shared/workspace/identity/workspace-scope'
import {
  isWorktreeHostIdentity,
  getExecutionHostIdFromWorktreeHostIdentity
} from '../../../shared/worktree/host-qualified-identity'
import { splitWorktreeIdForFilesystem } from '../../../shared/worktree/id'
import type { LibraryScope, LibraryView } from '../../../shared/skills/library/skill-library'
import type { SkillDiscoveryResult } from '../../../shared/skills/discovery/skills'
import { libraryDirectory, libraryProjectKey, readLibrary } from './library-store'
import { codexProviderSkills } from './library-codex-providers'
import { sortDiscoveredSkills } from '../discovery/skill-discovery-classification'
import { discoverSkills } from '../discovery/skill-native-discovery'
import type { SkillProviderRootOverrides } from '../providers/skill-provider-destinations'
import {
  NATIVE_CHAT_VISUALS_SKILL_NAME,
  resolveNativeChatVisualsSkillLocation
} from '../../native-chat/conversation-files/native-chat-visuals-skill-location'
import { admittedSkill } from '../../bots/bot-skill-projects'

export type ScopeTarget = {
  project?: string
  workspace?: string
  cwd?: string
  projectPath?: string
}

function projectTarget(store: RuntimeStore, repoId: string): ScopeTarget {
  const repo = store.getRepos().find((r) => r.id === repoId && isRepoOnCatalogHost(r))
  if (!repo) {
    throw new Error('Project unavailable on this host')
  }
  return { project: libraryProjectKey(store, repo), projectPath: repo.path }
}

export function scopeTarget(store: RuntimeStore, scope: LibraryScope): ScopeTarget {
  if (scope.kind === 'global') {
    return {}
  }
  if (scope.kind === 'project') {
    return projectTarget(store, scope.repoId)
  }
  if (scope.kind === 'group') {
    const group = store
      .getProjectGroups?.()
      .find((g) => g.id === scope.groupId && isRepoOnCatalogHost(g))
    if (!group) {
      throw new Error('Folder group unavailable')
    }
    return { project: `group:${group.id}`, projectPath: group.parentPath ?? undefined }
  }
  if (
    isWorktreeHostIdentity(scope.workspaceId) &&
    getExecutionHostIdFromWorktreeHostIdentity(scope.workspaceId) !== 'local'
  ) {
    throw new Error('Workspace belongs to another host')
  }
  const id = normalizeWorkspaceSessionKeyToWorkspaceId(scope.workspaceId)
  const parsed = parseWorkspaceKey(id)
  if (parsed?.type === 'folder') {
    const folders =
      store.getFolderWorkspaces?.().filter((folder) => folder.id === parsed.folderWorkspaceId) ?? []
    const folder = folders[0]
    if (!folder || folders.length !== 1 || !isRepoOnCatalogHost(folder)) {
      throw new Error('Folder workspace unavailable')
    }
    return {
      workspace: `folder:${folder.id}`,
      project: folder.projectId ? `project:${folder.projectId}` : `group:${folder.projectGroupId}`,
      projectPath:
        store
          .getProjectGroups?.()
          .find((group) => group.id === folder.projectGroupId && isRepoOnCatalogHost(group))
          ?.parentPath ?? undefined,
      cwd: folder.folderPath
    }
  }
  const parts = splitWorktreeIdForFilesystem(id)
  const meta = store.getWorktreeMetaForHost?.(id, 'local')
  if (!parts || !meta?.instanceId || (scope.instanceId && scope.instanceId !== meta.instanceId)) {
    throw new Error('Workspace changed or unavailable. Refresh the workspace.')
  }
  const project = projectTarget(store, parts.repoId)
  return {
    ...project,
    workspace: `instance:${meta.instanceId}`,
    cwd: meta.taskFolderRoot || parts.worktreePath
  }
}

export async function libraryView(
  store: RuntimeStore,
  scope: LibraryScope,
  providerRootOverrides?: SkillProviderRootOverrides
): Promise<LibraryView> {
  const target = scopeTarget(store, scope)
  if ((scope.kind === 'project' || scope.kind === 'group') && scope.selectionOnly) {
    const state = await readLibrary(libraryDirectory(store))
    const defaults = state.defaults[target.project!] ?? []
    return {
      entries: state.entries,
      defaults,
      selected: defaults,
      automatic: { skills: [], sources: [], scannedAt: Date.now() },
      projectRoots: [],
      usage: {}
    }
  }
  const cwd = target.cwd ?? target.projectPath
  const settings = store.getSettings()
  const [state, providers, automatic] = await Promise.all([
    readLibrary(libraryDirectory(store)),
    codexProviderSkills(settings, 'all'),
    discoverSkills({
      repos: [],
      cwd,
      includeCwd: !!cwd,
      refresh: true,
      providerRootOverrides,
      ...(!cwd ? { sourceKinds: ['home', 'bundled', 'plugin'] } : {})
    })
  ])
  const roots = new Set<string>()
  let result: SkillDiscoveryResult = { ...automatic, skills: [...automatic.skills] }
  if (target.projectPath) {
    const project =
      cwd === target.projectPath
        ? automatic
        : await discoverSkills({
            repos: [],
            cwd: target.projectPath,
            refresh: true,
            providerRootOverrides,
            sourceKinds: ['repo', 'plugin']
          })
    for (const source of project.sources) {
      if (source.sourceKind === 'repo') {
        roots.add(source.path)
      }
    }
    if (project !== automatic) {
      const paths = new Set(result.skills.map((skill) => skill.skillFilePath))
      result = {
        ...result,
        skills: [
          ...result.skills,
          ...project.skills.filter((skill) => !paths.has(skill.skillFilePath))
        ],
        sources: [...result.sources, ...project.sources]
      }
    }
  }
  if (providers.skills.length) {
    result.sources = [...result.sources, ...providers.sources]
    result.skills = sortDiscoveredSkills([...result.skills, ...providers.skills])
  }
  if (settings.nativeChatInlineVisuals !== false) {
    const visuals = await resolveNativeChatVisualsSkillLocation()
    if (visuals) {
      const directoryPath = join(visuals.skillsRoot, NATIVE_CHAT_VISUALS_SKILL_NAME)
      const skill = await admittedSkill(join(directoryPath, 'SKILL.md'))
      if (skill && !result.skills.some((item) => item.skillFilePath === skill.skillFile)) {
        result.skills.push({
          id: skill.skillFile,
          name: skill.name,
          description: skill.description,
          providers: [],
          sourceKind: 'bundled',
          sourceLabel: 'OrcaX',
          rootPath: visuals.skillsRoot,
          directoryPath,
          skillFilePath: skill.skillFile,
          installed: true,
          updatedAt: null
        })
      }
    }
  }
  const defaults = target.project ? (state.defaults[target.project] ?? []) : []
  const usage: LibraryView['usage'] = {}
  if (scope.kind === 'global' && state.entries.length) {
    const projects = new Set([
      ...store
        .getRepos()
        .filter((repo) => isRepoOnCatalogHost(repo))
        .map((repo) => libraryProjectKey(store, repo)),
      ...(store.getProjectGroups?.() ?? [])
        .filter((group) => isRepoOnCatalogHost(group))
        .map((group) => `group:${group.id}`)
    ])
    const workspaces = new Set([
      ...Object.values(
        store.getAllWorktreeMetaForHost?.('local') ?? store.getAllWorktreeMeta()
      ).map((meta) => `instance:${meta.instanceId}`),
      ...(store.getFolderWorkspaces?.() ?? [])
        .filter((folder) => isRepoOnCatalogHost(folder))
        .map((folder) => `folder:${folder.id}`)
    ])
    for (const entry of state.entries) {
      usage[entry.id] = { projects: 0, workspaces: 0 }
    }
    for (const [key, ids] of Object.entries(state.defaults)) {
      if (projects.has(key)) {
        for (const id of ids) {
          if (usage[id]) {
            usage[id].projects++
          }
        }
      }
    }
    for (const [key, ids] of Object.entries(state.workspaces)) {
      if (workspaces.has(key)) {
        for (const id of ids) {
          if (usage[id]) {
            usage[id].workspaces++
          }
        }
      }
    }
  }
  return {
    entries: state.entries,
    selected: target.workspace ? (state.workspaces[target.workspace] ?? []) : defaults,
    defaults,
    automatic: result,
    projectRoots: [...roots],
    usage
  }
}
