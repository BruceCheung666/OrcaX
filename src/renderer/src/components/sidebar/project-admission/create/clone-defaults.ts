import { useEffect, useState } from 'react'
import { parseExecutionHostId, type ExecutionHostId } from '#shared/execution-host/execution-host'
import { readCloneParentFolder } from './clone-parent-memory'
import { getRuntimeDefaultCreateProjectParent } from './runtime-create-project-parent'

export function getDefaultCloneParent(workspaceDir: string): string {
  if (!workspaceDir) {
    return ''
  }

  const trimmed = workspaceDir.replace(/[\\/]+$/, '')
  if (!trimmed) {
    return workspaceDir
  }

  const separatorIndex = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  const lastSegment = separatorIndex === -1 ? trimmed : trimmed.slice(separatorIndex + 1)

  if (lastSegment !== 'workspaces') {
    return workspaceDir
  }

  // Place clones beside OrcaX’s default workspaces tree.
  const parent = separatorIndex === -1 ? '' : trimmed.slice(0, separatorIndex)
  if (parent === '' && trimmed.startsWith('/')) {
    return '/'
  }
  if (/^[A-Za-z]:$/.test(parent)) {
    return `${parent}${trimmed[separatorIndex]}`
  }
  const separator = trimmed[separatorIndex]
  return parent.endsWith(`${separator}orcax`) ? `${parent}${separator}projects` : parent
}

export function getCloneDestinationAutoFill({
  step,
  cloneDestination,
  activeRuntimeEnvironmentId,
  workspaceDir,
  cloneStepAutoFilled
}: {
  step: string
  cloneDestination: string
  activeRuntimeEnvironmentId: string | null | undefined
  workspaceDir: string | null | undefined
  cloneStepAutoFilled: boolean
}): { destination: string } | null {
  if (step !== 'clone' || cloneStepAutoFilled || cloneDestination) {
    return null
  }
  if (activeRuntimeEnvironmentId?.trim()) {
    return null
  }
  const destination = readCloneParentFolder() || getDefaultCloneParent(workspaceDir ?? '')
  return destination ? { destination } : null
}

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
    const remembered = host.kind === 'local' ? readCloneParentFolder() : ''
    if (remembered) {
      setPath((previous) => previous ?? remembered)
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
