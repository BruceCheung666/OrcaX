import type { RuntimeSkillInstallQueries } from './runtime-skill-install-queries'
import type {
  RuntimeSkillCommandHost,
  RuntimeSkillCommandOwner
} from './runtime-skill-command-contract'

type LazySkillState = {
  readonly host: RuntimeSkillCommandHost
  loaded: RuntimeSkillInstallQueries | null
  loadingPromise: Promise<RuntimeSkillInstallQueries> | null
}

const lazyStates = new WeakMap<LazyRuntimeSkillCommands, LazySkillState>()

function getState(owner: LazyRuntimeSkillCommands): LazySkillState {
  const state = lazyStates.get(owner)
  if (!state) {
    throw new Error('LazyRuntimeSkillCommands state missing')
  }
  return state
}

function loadSkillCommands(owner: LazyRuntimeSkillCommands): Promise<RuntimeSkillInstallQueries> {
  const state = getState(owner)
  if (state.loaded) {
    return Promise.resolve(state.loaded)
  }
  if (!state.loadingPromise) {
    state.loadingPromise = import('./runtime-skill-install-queries')
      .then(({ RuntimeSkillInstallQueries: Ctor }) => {
        const instance = new Ctor(state.host)
        state.loaded = instance
        return instance
      })
      .catch((error: unknown) => {
        state.loadingPromise = null
        throw error
      })
  }
  return state.loadingPromise
}

export class LazyRuntimeSkillCommands implements RuntimeSkillCommandOwner {
  constructor(host: RuntimeSkillCommandHost) {
    lazyStates.set(this, {
      host,
      loaded: null,
      loadingPromise: null
    })
  }

  async installSharedSkillRequest(
    ...args: Parameters<RuntimeSkillCommandOwner['installSharedSkillRequest']>
  ) {
    return (await loadSkillCommands(this)).installSharedSkillRequest(...args)
  }

  async installSharedSkillBundleRequest(
    ...args: Parameters<RuntimeSkillCommandOwner['installSharedSkillBundleRequest']>
  ) {
    return (await loadSkillCommands(this)).installSharedSkillBundleRequest(...args)
  }

  async planLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['planLocalBundledSkills']>
  ) {
    const { planLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return planLocalBundledSkills(getState(this).host, ...args)
  }

  async executeLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['executeLocalBundledSkills']>
  ) {
    const { executeLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return executeLocalBundledSkills(getState(this).host, ...args)
  }

  async autoUpdateLocalBundledSkills(
    ...args: Parameters<RuntimeSkillCommandOwner['autoUpdateLocalBundledSkills']>
  ) {
    const { autoUpdateLocalBundledSkills } = await import('./runtime-bundled-skill-install')
    return autoUpdateLocalBundledSkills(getState(this).host, ...args)
  }

  getSharedSkillInstallProgress(operationId: string) {
    return getState(this).loaded?.getSharedSkillInstallProgress(operationId) ?? null
  }

  cancelSharedSkillInstall(operationId: string) {
    return getState(this).loaded?.cancelSharedSkillInstall(operationId) ?? false
  }

  async previewSharedSkillInstallRequest(
    ...args: Parameters<RuntimeSkillCommandOwner['previewSharedSkillInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).previewSharedSkillInstallRequest(...args)
  }

  async previewSharedSkillBundleInstallRequest(
    ...args: Parameters<RuntimeSkillCommandOwner['previewSharedSkillBundleInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).previewSharedSkillBundleInstallRequest(...args)
  }

  async removeSharedSkillInstallRequest(
    ...args: Parameters<RuntimeSkillCommandOwner['removeSharedSkillInstallRequest']>
  ) {
    return (await loadSkillCommands(this)).removeSharedSkillInstallRequest(...args)
  }

  async listManagedSkillInstalls(
    ...args: Parameters<RuntimeSkillCommandOwner['listManagedSkillInstalls']>
  ) {
    return (await loadSkillCommands(this)).listManagedSkillInstalls(...args)
  }

  async skillInstallDestinationUsesSsh(
    ...args: Parameters<RuntimeSkillCommandOwner['skillInstallDestinationUsesSsh']>
  ) {
    return (await loadSkillCommands(this)).skillInstallDestinationUsesSsh(...args)
  }

  async resolveSkillDiscoveryProviderRoots(
    ...args: Parameters<RuntimeSkillCommandOwner['resolveSkillDiscoveryProviderRoots']>
  ) {
    const { resolveSkillDiscoveryProviderRoots } = await import('./runtime-skill-install-authority')
    return resolveSkillDiscoveryProviderRoots(getState(this).host, ...args)
  }

  async beginSkillUpload(...args: Parameters<RuntimeSkillCommandOwner['beginSkillUpload']>) {
    return (await loadSkillCommands(this)).beginSkillUpload(...args)
  }

  async appendSkillUploadChunk(
    ...args: Parameters<RuntimeSkillCommandOwner['appendSkillUploadChunk']>
  ) {
    return (await loadSkillCommands(this)).appendSkillUploadChunk(...args)
  }

  async commitSkillUpload(...args: Parameters<RuntimeSkillCommandOwner['commitSkillUpload']>) {
    return (await loadSkillCommands(this)).commitSkillUpload(...args)
  }

  async cancelSkillUpload(...args: Parameters<RuntimeSkillCommandOwner['cancelSkillUpload']>) {
    return (await loadSkillCommands(this)).cancelSkillUpload(...args)
  }

  async disposeSkillUploadSessions(): Promise<void> {
    const state = getState(this)
    if (state.loaded) {
      return state.loaded.disposeSkillUploadSessions()
    }
    if (state.loadingPromise) {
      const instance = await state.loadingPromise.catch(() => null)
      if (instance) {
        return instance.disposeSkillUploadSessions()
      }
    }
  }
}
