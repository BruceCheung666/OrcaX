import {
  getRepoRoutingConnectionId,
  isRepoOnCatalogHost,
  parseRoutableExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getRuntimePathBasename } from '../../../../../../shared/file-access/cross-platform-path'
import type { ProjectMemberPathProbe } from '../../../../../../shared/project/project-types'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { browseRuntimeServerDirectory } from '@/runtime/files/reads/runtime-server-directory-browser'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

export function projectMemberTarget(repo: Repo): RuntimeClientTarget | null {
  if (isRepoOnCatalogHost(repo)) {
    return { kind: 'local' }
  }
  const host = parseRoutableExecutionHostId(repo.executionHostId)
  // A server's nested SSH checkout is not on the server's own filesystem.
  return host?.kind === 'runtime' && !getRepoRoutingConnectionId(repo)
    ? { kind: 'environment', environmentId: host.environmentId }
    : null
}

export async function probeProjectMemberPath(
  target: RuntimeClientTarget,
  path: string
): Promise<ProjectMemberPathProbe> {
  if (target.kind === 'local') {
    return window.api.projects.probeMemberPath({ path })
  }
  try {
    return await callRuntimeRpc<ProjectMemberPathProbe>(
      target,
      'project.probeMemberPath',
      { path },
      { timeoutMs: 15_000, wake: true }
    )
  } catch (error) {
    if (!hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      throw error
    }
  }
  // Older servers list hidden entries, including worktree .git files, but cannot read origin here.
  const { resolvedPath, entries } = await browseRuntimeServerDirectory(target.environmentId, path, {
    wake: true
  })
  return {
    path: resolvedPath,
    displayName: getRuntimePathBasename(resolvedPath) || resolvedPath,
    kind: entries.some((entry) => entry.name === '.git' && !entry.isSymlink) ? 'git' : 'folder'
  }
}
