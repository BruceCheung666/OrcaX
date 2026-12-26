import {
  LibraryImport,
  LibraryPreview,
  LibraryRemoval,
  LibraryScope,
  LibrarySelection
} from '../../../../../shared/skills/library/skill-library'
import { retireAtRestCommandContext } from '../../../../native-chat/agent-session-wire/options/at-rest-command-context'
import { defineMethod } from '../../core'

export const SKILL_LIBRARY_METHODS = [
  defineMethod({
    name: 'skills.libraryList',
    permission: 'skills-admin',
    share: 'not-shared',
    params: LibraryScope,
    handler: async (scope, { runtime }) => {
      const { libraryView } = await import('../../../../skills/library/library-scope')
      return libraryView(
        runtime.requireStore(),
        scope,
        'selectionOnly' in scope && scope.selectionOnly
          ? undefined
          : await runtime.resolveSkillDiscoveryProviderRoots({ kind: 'native-host' })
      )
    }
  }),
  defineMethod({
    name: 'skills.libraryPreview',
    permission: 'skills-admin',
    share: 'not-shared',
    params: LibraryPreview,
    handler: async (params, { runtime }) => {
      const { libraryDirectory } = await import('../../../../skills/library/library-store')
      const { previewLibrary } = await import('../../../../skills/library/library-import')
      return previewLibrary(libraryDirectory(runtime.requireStore()), params)
    }
  }),
  defineMethod({
    name: 'skills.libraryImport',
    permission: 'skills-admin',
    share: 'not-shared',
    params: LibraryImport,
    handler: async (params, { runtime }) => {
      const { libraryDirectory } = await import('../../../../skills/library/library-store')
      const { importLibrary } = await import('../../../../skills/library/library-import')
      await importLibrary(libraryDirectory(runtime.requireStore()), params)
      retireAtRestCommandContext()
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'skills.libraryRemove',
    permission: 'skills-admin',
    share: 'not-shared',
    params: LibraryRemoval,
    handler: async (params, { runtime }) => {
      const { libraryDirectory } = await import('../../../../skills/library/library-store')
      const { removeLibraryEntry } = await import('../../../../skills/library/library-import')
      await removeLibraryEntry(libraryDirectory(runtime.requireStore()), params)
      retireAtRestCommandContext()
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'skills.librarySelect',
    permission: 'skills-admin',
    share: 'not-shared',
    params: LibrarySelection,
    handler: async ({ scope, ids, previous }, { runtime }) => {
      const { libraryDirectory, changeLibrary, saveSelection } =
        await import('../../../../skills/library/library-store')
      const { scopeTarget } = await import('../../../../skills/library/library-scope')
      const store = runtime.requireStore()
      await changeLibrary(libraryDirectory(store), (state) => {
        const { workspace, project } = scopeTarget(store, scope)
        const key = workspace ?? project
        if (!key) {
          throw new Error('Choose a project or workspace')
        }
        saveSelection(state, workspace ? 'workspaces' : 'defaults', key, ids, previous)
      })
      if (scope.kind === 'workspace') {
        retireAtRestCommandContext(scope.workspaceId)
      }
      return { ok: true }
    }
  })
]
