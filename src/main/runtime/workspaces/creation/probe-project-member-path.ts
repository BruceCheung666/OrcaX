import { stat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import { stripCredentialsFromMessage } from '../../../../shared/git/remotes/git-remote-error'
import { normalizeGitRemoteUrl } from '../../../../shared/git/remotes/git-remote-identity'
import type { ProjectMemberPathProbe } from '../../../../shared/project/project-types'
import { hasGitMarker } from '../../files/server-browse/browse-git-repo-marker'
import { isServerDriveListRequest } from '../../files/server-browse/windows-drive-listing'
import { runTaskFolderGit } from '../task-folder/task-folder-git'

export async function probeProjectMemberPath(input: string): Promise<ProjectMemberPathProbe> {
  if (!isAbsolute(input) || isServerDriveListRequest(input)) {
    throw new Error('Select an absolute directory path on the project host.')
  }
  const path = resolve(input)
  if (!(await stat(path)).isDirectory()) {
    throw new Error(`${path} is not a directory`)
  }
  const displayName = basename(path) || path
  if (!(await hasGitMarker(path))) {
    return { path, displayName, kind: 'folder' }
  }
  const origin = await runTaskFolderGit(path, ['config', '--get', 'remote.origin.url']).catch(
    () => ''
  )
  // Never send URL credentials or signed query parameters with a project member.
  const remoteUrl = origin.includes('://')
    ? stripCredentialsFromMessage(origin).replace(/[?#].*$/, '')
    : origin
  const canonicalKey = normalizeGitRemoteUrl(remoteUrl)
  return {
    path,
    displayName,
    kind: 'git',
    ...(canonicalKey
      ? { gitRemoteIdentity: { canonicalKey, remoteName: 'origin', remoteUrl } }
      : {})
  }
}
