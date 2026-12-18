import { ipcRenderer } from 'electron'
import { subscribeToIpc } from '../subscribe-to-ipc'
import type {
  SkillDeletePlan,
  SkillDeleteRequest,
  SkillDeleteResult
} from '../../../shared/skills/deletion/skill-delete-contract'
import type {
  SkillDiscoveryResult,
  SkillDiscoveryTarget
} from '../../../shared/skills/discovery/skills'
import type {
  SkillBundleInstallPreviewInput,
  SkillBundleInstallPreviewOperation,
  SkillInstallPreviewInput,
  SkillInstallPreviewOperation,
  ManagedSkillInstallListOperation,
  SkillRemoveInput,
  SkillRemoveOperation,
  SkillInstallProgress
} from '../../../shared/skills/sharing/skill-sharing-contract'
import type {
  BundledSkillAutoUpdateRequest,
  LocalBundledSkillExecuteRequest,
  BundledSkillInstallResult,
  BundledSkillPlan,
  LocalBundledSkillPlanRequest
} from '../../../shared/skills/bundled/bundled-skill-plan'
import type { PreloadApi } from '../../api-types'

async function unavailable(): Promise<never> {
  throw new Error('cloud_unavailable')
}

export const skillsApi = {
  discover: (target?: SkillDiscoveryTarget): Promise<SkillDiscoveryResult> =>
    ipcRenderer.invoke('skills:discover', target),
  bundledPlan: (request?: LocalBundledSkillPlanRequest): Promise<BundledSkillPlan> =>
    ipcRenderer.invoke('skills:bundledPlan', request ?? {}),
  bundledExecute: (request: LocalBundledSkillExecuteRequest): Promise<BundledSkillInstallResult> =>
    ipcRenderer.invoke('skills:bundledExecute', request),
  bundledAutoUpdate: (request: BundledSkillAutoUpdateRequest): Promise<BundledSkillInstallResult> =>
    ipcRenderer.invoke('skills:bundledAutoUpdate', request),
  prepareShare: unavailable,
  publishShare: unavailable,
  cancelShare: unavailable,
  releaseShare: unavailable,
  resolveShare: unavailable,
  installShare: unavailable,
  installBundleShare: unavailable,
  installBundlePackageVersion: unavailable,
  installPackageVersion: unavailable,
  cancelInstall: async () => ({ cancelled: false }),
  previewInstall: (input: SkillInstallPreviewInput): Promise<SkillInstallPreviewOperation> =>
    ipcRenderer.invoke('skills:previewInstall', input),
  previewBundleInstall: (
    input: SkillBundleInstallPreviewInput
  ): Promise<SkillBundleInstallPreviewOperation> =>
    ipcRenderer.invoke('skills:previewBundleInstall', input),
  removeInstall: (input: SkillRemoveInput): Promise<SkillRemoveOperation> =>
    ipcRenderer.invoke('skills:removeInstall', input),
  deleteSupported: (): Promise<boolean> => Promise.resolve(true),
  previewDelete: (request: SkillDeleteRequest): Promise<SkillDeletePlan> =>
    ipcRenderer.invoke('skills:previewDelete', request),
  delete: (request: SkillDeleteRequest): Promise<SkillDeleteResult> =>
    ipcRenderer.invoke('skills:delete', request),
  listManagedInstalls: (environmentId?: string): Promise<ManagedSkillInstallListOperation> =>
    ipcRenderer.invoke('skills:listManagedInstalls', environmentId),
  getPackage: unavailable,
  listOwnedShares: unavailable,
  revokeShare: unavailable,
  deletePackage: unavailable,
  listWslDistros: (environmentId?: string): Promise<string[]> =>
    ipcRenderer.invoke('skills:listWslDistros', environmentId),
  onInstallProgress: (callback: (progress: SkillInstallProgress) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, progress: SkillInstallProgress): void =>
      callback(progress)
    return subscribeToIpc('skills:installProgress', listener)
  },
  onShareProgress: () => () => {}
} satisfies PreloadApi['skills']
