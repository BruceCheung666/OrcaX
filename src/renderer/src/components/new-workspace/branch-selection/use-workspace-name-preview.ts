import { useEffect, useState } from 'react'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { WorkspaceNamePreview } from '../../../../../shared/workspace/workspace'
import { WORKSPACE_NAMING_RUNTIME_CAPABILITY } from '../../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'

export function useWorkspaceNamePreview(
  hostId: ExecutionHostId | undefined,
  name: string,
  directory?: string,
  projectId?: string,
  repoId?: string
): WorkspaceNamePreview | undefined {
  const [result, setResult] = useState<{ key: string; data: WorkspaceNamePreview }>()
  const key = JSON.stringify([hostId, name, directory, projectId, repoId])
  useEffect(() => {
    const target = hostId && ipcOrRuntimeTargetForHostId(hostId)
    if (!target || (!name.trim() && !directory)) {
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const preview = async () => {
      if (
        target.kind === 'environment' &&
        !(await runtimeEnvironmentSupportsCapability(
          target.environmentId,
          WORKSPACE_NAMING_RUNTIME_CAPABILITY,
          4000,
          signal
        ))
      ) {
        return
      }
      const data = await callRuntimeRpc<WorkspaceNamePreview | null>(
        target,
        'workspace.preview',
        {
          ...(projectId ? { kind: 'workspace', projectId, repoId } : { kind: 'project' }),
          name,
          directory: directory || undefined
        },
        { signal, wake: false, timeoutMs: 4000, background: true }
      )
      if (!signal.aborted) {
        setResult(data ? { key, data } : undefined)
      }
    }
    const timer = setTimeout(() => {
      // Older hosts can still create with automatic names.
      void preview().catch(() => undefined)
    }, 200)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [hostId, name, directory, projectId, repoId, key])
  return result?.key === key ? result.data : undefined
}
