import { codexProviderErrorMessage } from './codex-provider-error-message'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import type { AgentDetectionTarget } from '@/lib/agent-session/launch/inventory/useDetectedAgents'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type {
  CodexProvider,
  CodexProvidersSettings
} from '../../../../../../shared/agent-accounts/codex/codex-providers'
import type {
  CodexProviderReply,
  CodexProviderRequest
} from '../../../../../../shared/rpc-contract/agent-launch/codex-provider-params'
import { AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY } from '../../../../../../shared/agent-launch/contracts/agent-launch-runtime-capability'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogError } from '@/components/ui/dialog-parts'
import { notifyHostAgentLaunchSettingsChanged } from '@/runtime/agent-launch-settings/agent-launch-settings-transport'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { getRuntimeEnvironmentRevision } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { CodexProviderEditor } from './CodexProviderEditor'

type Action =
  | { type: 'edit'; provider?: CodexProvider }
  | { type: 'remove'; provider: CodexProvider }

export function HostCodexProviderSettings({
  target,
  ...props
}: {
  target: AgentDetectionTarget
  settings: CodexProvidersSettings
  hostName: string | null
  refresh?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  if (isWebClientLocation() || target.kind === 'ssh') {
    return (
      <p className="text-xs text-muted-foreground">
        {isWebClientLocation()
          ? t('codexProviders.desktop', 'Manage providers on this host from the OrcaX desktop app.')
          : t(
              'codexProviders.ssh',
              'Connect this host through OrcaX Server to manage providers securely.'
            )}
      </p>
    )
  }
  const id = target.kind === 'runtime' ? target.environmentId : null
  return <CodexProviderSettings key={id ?? 'local'} environmentId={id} {...props} />
}

export function CodexProviderSettings({
  settings,
  environmentId,
  hostName,
  refresh
}: {
  settings: CodexProvidersSettings
  environmentId: string | null
  hostName: string | null
  refresh?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [action, setAction] = useState<Action>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision] = useState(() =>
    environmentId ? getRuntimeEnvironmentRevision(environmentId) : undefined
  )
  const open = (next?: Action): void => {
    setError('')
    setAction(next)
  }
  const request = async (data: CodexProviderRequest): Promise<CodexProviderReply> => {
    if (
      environmentId &&
      (revision === undefined ||
        !(await runtimeEnvironmentSupportsCapability(
          environmentId,
          AGENT_LAUNCH_CODEX_PROVIDERS_CAPABILITY
        )))
    ) {
      throw new Error(
        t(
          'codexProviders.updateHost',
          'Reconnect or update the execution host to manage Codex providers.'
        )
      )
    }
    const result = await callRuntimeRpc<CodexProviderReply>(
      runtimeTargetForOwnerEnvironment(environmentId),
      'settings.codexProviders',
      data,
      { timeoutMs: 45_000, expectedEnvironmentPairingRevision: revision }
    )
    if (result.settings) {
      if (environmentId) {
        notifyHostAgentLaunchSettingsChanged({ environmentId, pairingRevision: revision })
      }
      refresh?.()
    }
    return result
  }
  const change = async (data: CodexProviderRequest): Promise<void> => {
    setError('')
    setBusy(true)
    try {
      await request(data)
      open()
    } catch (cause) {
      setError(codexProviderErrorMessage(t, cause))
    }
    setBusy(false)
  }
  const providers = settings.codexProviders ?? []
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{t('codexProviders.title', 'Codex providers')}</span>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={busy}
          onClick={() => open({ type: 'edit' })}
        >
          <Plus className="size-3" />
          {t('codexProviders.add', 'Add provider')}
        </Button>
      </div>
      {providers.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'codexProviders.empty',
            'Add a Responses API provider to use Third-party Codex. Each provider has its own credentials and history on this host.'
          )}
        </p>
      ) : null}
      {providers.map((provider) => {
        const isDefault = provider.id === settings.defaultCodexProviderId
        return (
          <div key={provider.id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Switch
              size="compact"
              checked={provider.enabled}
              disabled={busy}
              aria-label={t('codexProviders.enabled', 'Enable {{name}}', { name: provider.name })}
              onCheckedChange={(enabled) =>
                void change({ type: 'save', create: false, provider: { ...provider, enabled } })
              }
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm">{provider.name}</div>
              <div className="truncate text-xs text-muted-foreground" title={provider.baseUrl}>
                {provider.model}
              </div>
            </div>
            {isDefault ? (
              <span className="text-xs text-muted-foreground">
                {t('codexProviders.default', 'Default')}
              </span>
            ) : provider.enabled ? (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => void change({ type: 'default', id: provider.id })}
              >
                {t('codexProviders.makeDefault', 'Set default')}
              </Button>
            ) : null}
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy}
              onClick={() => open({ type: 'edit', provider })}
            >
              {t('codexProviders.edit', 'Edit')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost-muted-destructive"
              disabled={busy}
              onClick={() => open({ type: 'remove', provider })}
            >
              {t('codexProviders.remove', 'Remove')}
            </Button>
          </div>
        )
      })}
      {!action && error ? <DialogError>{error}</DialogError> : null}
      {action?.type === 'edit' ? (
        <CodexProviderEditor
          provider={action.provider}
          hostName={hostName ?? environmentId ?? t('codexProviders.local', 'This device')}
          request={request}
          onClose={() => open()}
        />
      ) : null}
      {action?.type === 'remove' ? (
        <Dialog
          open
          onOpenChange={(value) => {
            if (!value && !busy) {
              open()
            }
          }}
        >
          <DialogContent size="confirm" surface="security" busy={busy}>
            <DialogHeader>
              <DialogTitle>
                {t('codexProviders.confirm', 'Remove {{name}}?', { name: action.provider.name })}
              </DialogTitle>
              <DialogDescription>
                {t(
                  'codexProviders.removeInfo',
                  'This removes the saved credential and stops new runs. The provider directory and read-only history stay on this host. Existing tasks keep their original binding.'
                )}
              </DialogDescription>
            </DialogHeader>
            {error ? <DialogError>{error}</DialogError> : null}
            <DialogFooter>
              <DialogCancel />
              <Button
                variant="destructive"
                size="sm"
                disabled={busy}
                onClick={() => void change({ type: 'remove', id: action.provider.id })}
              >
                {t('codexProviders.remove', 'Remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
