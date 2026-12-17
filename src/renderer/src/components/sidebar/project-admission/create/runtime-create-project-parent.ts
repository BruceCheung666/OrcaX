import { browseRuntimeServerDirectory } from '@/runtime/files/reads/runtime-server-directory-browser'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { getDefaultCreateProjectParent } from './create-project-defaults'

/** Resolve both create and clone destinations on the selected host. */
export async function getRuntimeDefaultCreateProjectParent(
  environmentId: string,
  timeoutMs: number
): Promise<string> {
  try {
    const result = await callRuntimeRpc<{ parentPath: string }>(
      { kind: 'environment', environmentId },
      'repo.defaultCreateParent',
      undefined,
      { timeoutMs }
    )
    return result.parentPath
  } catch (error) {
    if (!(error instanceof RuntimeRpcCallError) || error.code !== 'method_not_found') {
      throw error
    }
    // Older hosts can still tell us their home directory.
    const home = await browseRuntimeServerDirectory(environmentId, '~')
    return getDefaultCreateProjectParent(home.resolvedPath)
  }
}
