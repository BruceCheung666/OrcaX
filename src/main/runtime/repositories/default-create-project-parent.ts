import { homedir } from 'node:os'
import { isAbsolute } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import {
  getDefaultProjectsDir,
  getDefaultWorkspaceDir
} from '../../../shared/worktree/paths/default-directories'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host/execution-host'
import { getEffectiveHostSetting } from '../../../shared/execution-host/host-setting-overrides'

export { getDefaultProjectsDir as defaultProjectsDirectory }

/** New projects and clones share the host's explicit absolute location, never the stock worktree root. */
export function getDefaultCreateProjectParent(
  settings: Pick<GlobalSettings, 'hostSettingOverrides'> & { workspaceDir?: string }
): string {
  const home = homedir()
  const configured = getEffectiveHostSetting(
    settings,
    LOCAL_EXECUTION_HOST_ID,
    'defaultWorktreeLocation',
    settings.workspaceDir ?? ''
  ).trim()
  const isUntouchedDefault =
    normalizeRuntimePathForComparison(configured) ===
    normalizeRuntimePathForComparison(getDefaultWorkspaceDir(home))
  if (configured && isAbsolute(configured) && !isUntouchedDefault) {
    return configured
  }
  return getDefaultProjectsDir(home)
}
