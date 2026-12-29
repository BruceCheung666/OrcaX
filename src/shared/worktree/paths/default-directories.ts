import { isWindowsAbsolutePathLike } from '../../file-access/cross-platform-path'

function defaultDirectory(home: string, folder: 'projects' | 'workspaces'): string {
  if (!home) {
    return ''
  }
  const windows = isWindowsAbsolutePathLike(home) && home.includes('\\')
  const root = home.replace(windows ? /[\\/]+$/ : /\/+$/, '')
  return [root, 'orcax', folder].join(windows ? '\\' : '/')
}

export function getDefaultWorkspaceDir(home: string): string {
  return defaultDirectory(home, 'workspaces')
}

export function getDefaultProjectsDir(home: string): string {
  return defaultDirectory(home, 'projects')
}
