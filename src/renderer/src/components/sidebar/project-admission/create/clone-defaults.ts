import { useEffect, useState } from 'react'
import {
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import { getRuntimeDefaultCreateProjectParent } from './runtime-create-project-parent'

export function useCloneDestination(hostId: ExecutionHostId | null, active: boolean) {
  const [owner, setOwner] = useState(hostId)
  const [path, setPath] = useState<string | null>(null)
  if (hostId !== owner) {
    setOwner(hostId)
    setPath(null)
  }

  useEffect(() => {
    const host = parseExecutionHostId(hostId)
    if (!active || path !== null || !host || host.kind === 'ssh') {
      return
    }
    let current = true
    const request =
      host.kind === 'runtime'
        ? getRuntimeDefaultCreateProjectParent(host.environmentId, 3000)
        : window.api.repos.getDefaultCreateProjectParent()
    void request
      .then((parent) => {
        if (current) {
          // An empty string is also a deliberate edit.
          setPath((previous) => previous ?? parent)
        }
      })
      .catch(() => {
        // Leave the field editable if the selected host cannot suggest a folder.
      })
    return () => {
      current = false
    }
  }, [active, hostId, path])

  return [path ?? '', setPath] as const
}
