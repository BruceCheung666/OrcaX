import { useRemoteServerUpdates } from '@/runtime/hosts/updates/use-remote-server-updates'

/** Whether the server-update dialog can update a server; any other phase would end on "up to date". */
export function useServerUpdatable(): (environmentId: string) => boolean {
  const remoteServerUpdates = useRemoteServerUpdates()
  return (environmentId) => {
    const phase = remoteServerUpdates.get(environmentId)?.phase
    return phase === 'available' || phase === 'failed'
  }
}
