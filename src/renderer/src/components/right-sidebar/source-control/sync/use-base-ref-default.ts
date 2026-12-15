import { useEffect, useMemo, useState } from 'react'
import {
  watchRuntimeRepoBaseRefDefault,
  type RuntimeRepoBaseRefDefault
} from '@/runtime/source-control/references/runtime-repo-client'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function useSourceControlBaseRefDefault({
  activeRepoConnectionId,
  activeRepoExecutionHostId,
  activeRepoId,
  isBranchVisible,
  isFolder
}: {
  activeRepoConnectionId: string | null
  activeRepoExecutionHostId: ExecutionHostId | null
  activeRepoId: string | null
  isBranchVisible: boolean
  isFolder: boolean
}): RuntimeRepoBaseRefDefault | null {
  const owner = useMemo(
    () => ({
      repoId: activeRepoId,
      hostId: activeRepoExecutionHostId,
      connectionId: activeRepoConnectionId
    }),
    [activeRepoId, activeRepoExecutionHostId, activeRepoConnectionId]
  )
  const [resolved, setResolved] = useState<{
    owner: typeof owner
    result: RuntimeRepoBaseRefDefault
  } | null>(null)
  useEffect(() => {
    if (!isBranchVisible || !owner.repoId || !owner.hostId || isFolder) {
      return
    }
    return watchRuntimeRepoBaseRefDefault(owner.hostId, owner.repoId, {
      onResult: (result) => setResolved({ owner, result }),
      onError: (err) => {
        console.error('[SourceControl] getBaseRefDefault failed', err)
        setResolved({ owner, result: { defaultBaseRef: null, remoteCount: 0 } })
      }
    })
  }, [owner, isBranchVisible, isFolder])
  // An old response must never start a comparison in a different checkout.
  return resolved?.owner === owner ? resolved.result : null
}
