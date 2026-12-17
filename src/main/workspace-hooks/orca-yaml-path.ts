import { projectYamlPath } from '../../shared/workspace-setup/project-yaml-path'
import { windowsFsPath } from '../wsl/filesystem/wsl-unc-drive-fs-path'

export function orcaYamlPath(repoPath: string): Promise<string> {
  return projectYamlPath(windowsFsPath(repoPath))
}
