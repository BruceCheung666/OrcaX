import { useTranslate } from '@/i18n/use-translate'
import { useHostAgentMenuSettings } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { useAppStateViewActive } from '@/store/retained-views/app-state-view'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useAgentMenuLaunchFacts } from './launch-menu/agent-menu-launch-facts'

type ProfileProps = { id: string; executionHostId: string }

export function CodexProfileLabel(props: ProfileProps): React.JSX.Element {
  return props.executionHostId === LOCAL_EXECUTION_HOST_ID ? (
    <LocalProfile id={props.id} />
  ) : (
    <HostProfile {...props} />
  )
}

function LocalProfile({ id }: Pick<ProfileProps, 'id'>): React.JSX.Element {
  const name = useAppStoreKey('settings', (settings) =>
    settings ? settings.codexProfiles?.find((profile) => profile.id === id)?.name : null
  )
  return <ProfileLabel name={name} />
}

function HostProfile({ id, executionHostId }: ProfileProps): React.JSX.Element {
  const owner = useAgentMenuLaunchFacts({ kind: 'floating', executionHostId })
  const active = useAppStateViewActive()
  const { settings, pending } = useHostAgentMenuSettings(owner, null, active, false)
  const name = settings?.codexProfiles?.find((profile) => profile.id === id)?.name
  return <ProfileLabel name={pending ? null : name} />
}

function ProfileLabel({ name }: { name: string | null | undefined }): React.JSX.Element {
  const t = useTranslate()
  const agent = t('auto.lib.agent.catalog.760bc6883d', 'Codex')
  const text =
    name === null
      ? '…'
      : (name ?? t('settings.agents.codexProfiles.unavailable', 'Profile unavailable'))
  return (
    <span className="pane-codex-profile" title={`${agent} · ${text}`}>
      <span>{agent} · </span>
      <bdi>{text}</bdi>
    </span>
  )
}
