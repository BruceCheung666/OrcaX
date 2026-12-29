import { HOSTS_BEFORE, isMethodMissing } from '#shared/older-versions/hosts-before'
import { browseRuntimeServerDirectory } from '@/runtime/files/reads/runtime-server-directory-browser'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getDefaultCreateProjectParent } from './create-project-defaults'

/** Resolve both create and clone destinations on the selected host. */
export async function getRuntimeDefaultCreateProjectParent(
  environmentId: string,
  timeoutMs: number
): Promise<string> {
  try {
    const result = await callRuntimeRpc(
      { kind: 'environment', environmentId },
      'repo.defaultCreateParent',
      undefined,
      { timeoutMs }
    )
    return result.parentPath
  } catch (error) {
    if (!isMethodMissing(error, HOSTS_BEFORE.v1_4_263)) {
      throw error
    }
    // Older hosts can still tell us their home directory.
    const home = await browseRuntimeServerDirectory(environmentId, '~')
    return getDefaultCreateProjectParent(home.resolvedPath)
  }
}
