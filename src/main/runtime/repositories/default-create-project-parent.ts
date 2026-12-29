import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  getDefaultProjectsDir,
  getDefaultWorkspaceDir
} from '#shared/worktree/paths/default-directories'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'

export { getDefaultProjectsDir as defaultProjectsDirectory }

/** New projects and clones share the host's explicit absolute location, never the stock worktree root. */
export function getDefaultCreateProjectParent(
  settings: Partial<Pick<GlobalSettings, 'workspaceDir'>>
): string {
  const home = homedir()
  const configured = (settings.workspaceDir ?? '').trim()
  const isUntouchedDefault =
    normalizeRuntimePathForComparison(configured) ===
    normalizeRuntimePathForComparison(getDefaultWorkspaceDir(home))
  if (configured && isAbsolute(configured) && !isUntouchedDefault) {
    return configured
  }
  return getDefaultProjectsDir(home)
}
