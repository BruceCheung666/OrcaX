import { codexProviderErrorMessage } from './codex-provider-error-message'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel, DialogDisclosure, DialogError } from '@/components/ui/dialog-parts'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import {
  type CodexProvider,
  validateCodexProvider,
  validateCodexProviderEndpoint
} from '../../../../../../shared/agent-accounts/codex/codex-providers'
import type {
  CodexProviderRequest,
  CodexProviderReply
} from '../../../../../../shared/rpc-contract/agent-launch/codex-provider-params'
import { CodexModelCapabilities } from './CodexModelCapabilities'

function modelList(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).filter(Boolean))]
}

export function CodexProviderEditor({
  provider,
  hostName,
  request,
  onClose
}: {
  provider?: CodexProvider
  hostName: string
  request: (data: CodexProviderRequest) => Promise<CodexProviderReply>
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [id] = useState(() => provider?.id ?? createNonSecureContextUuid())
  const [name, setName] = useState(provider?.name ?? '')
  const [url, setUrl] = useState(provider?.baseUrl ?? '')
  const [byEnv, setByEnv] = useState(Boolean(provider?.apiKeyEnv))
  const [variable, setVariable] = useState(provider?.apiKeyEnv ?? '')
  const [secret, setSecret] = useState('')
  const [model, setModel] = useState(provider?.model ?? '')
  const [models, setModels] = useState(
    provider ? [...new Set([provider.model, ...provider.models])].join('\n') : ''
  )
  const [capabilities, setCapabilities] = useState(provider?.modelCapabilities ?? [])
  const [instructions, setInstructions] = useState(provider?.shareInstructions ?? false)
  const [skills, setSkills] = useState(provider?.shareSkills ?? false)
  const [directory, setDirectory] = useState('')
  const [pending, setPending] = useState<string>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const choices = modelList(models)
  const available = [...new Set([model.trim(), ...choices].filter(Boolean))]
  const busy = Boolean(pending)
  const update = async (type: 'test' | 'models' | 'save' | 'directory'): Promise<void> => {
    setPending(type)
    setError('')
    setNotice('')
    const perform = async () => {
      if (type === 'directory') {
        setDirectory((await request({ type, id })).directory ?? '')
        return
      }
      const endpoint = { id, baseUrl: url.trim(), ...(byEnv ? { apiKeyEnv: variable.trim() } : {}) }
      validateCodexProviderEndpoint(endpoint)
      const apiKey = byEnv ? undefined : secret.trim() || undefined
      if (!byEnv && !apiKey && (!provider || provider.apiKeyEnv)) {
        throw new Error(
          t('codexProviders.keyRequired', 'Enter an API key or select a host environment variable.')
        )
      }
      if (type === 'models') {
        const { imported } = await request({ type, ...endpoint, apiKey })
        if (imported) {
          setModels([...new Set([...choices, ...imported.models])].join('\n'))
          setCapabilities([
            ...capabilities,
            ...imported.modelCapabilities.filter(
              (row) => !capabilities.some((old) => old.id === row.id)
            )
          ])
          if (!model.trim()) {
            setModel(imported.models[0] ?? '')
          }
          setNotice(
            t(
              'codexProviders.imported',
              'Retrieved {{count}} models. Review the list before saving.',
              { count: imported.models.length }
            )
          )
        }
      } else if (type === 'test') {
        await request({ type, ...endpoint, apiKey, model: model.trim() })
        setNotice(t('codexProviders.connected', 'This model answered a Responses API request.'))
      } else {
        const next: CodexProvider = {
          ...endpoint,
          name: name.trim(),
          enabled: provider?.enabled ?? true,
          model: model.trim(),
          models: choices,
          modelCapabilities: capabilities.filter((row) => available.includes(row.id)),
          shareInstructions: instructions,
          shareSkills: skills
        }
        validateCodexProvider(next)
        await request({ type, provider: next, create: !provider, apiKey })
        setSecret('')
        onClose()
      }
    }
    try {
      await perform()
    } catch (cause) {
      setError(codexProviderErrorMessage(t, cause))
    }
    setPending(undefined)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" surface="security" scrollable busy={busy}>
        <DialogHeader>
          <DialogTitle>
            {provider
              ? t('codexProviders.editTitle', 'Edit Codex provider')
              : t('codexProviders.add', 'Add provider')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'codexProviders.host',
              'Credentials and sessions belong to {{host}}. Only use a Responses API endpoint you trust.',
              { host: hostName }
            )}
          </DialogDescription>
        </DialogHeader>
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-3 text-xs"
          onChange={() => {
            setNotice('')
            setError('')
          }}
        >
          {provider?.enabled === false ? (
            <p className="text-muted-foreground">
              {t(
                'codexProviders.disabled',
                'Enable this provider to test the connection or import models.'
              )}
            </p>
          ) : null}
          <label className="grid gap-1">
            {t('codexProviders.name', 'Provider name')}
            <Input value={name} maxLength={64} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="grid gap-1">
            {t('codexProviders.url', 'API base URL')}
            <Input
              readOnly={Boolean(provider)}
              value={url}
              spellCheck={false}
              placeholder={t('codexProviders.urlExample', 'https://api.example.com/v1')}
              onChange={(event) => setUrl(event.target.value)}
            />
            {provider ? (
              <span className="text-muted-foreground">
                {t(
                  'codexProviders.fixed',
                  'Add another provider to change the endpoint. This protects existing sessions and credentials.'
                )}
              </span>
            ) : null}
          </label>
          <div className="space-y-2">
            <label className="flex items-center gap-2">
              <Checkbox
                checked={byEnv}
                onCheckedChange={(checked) => {
                  setByEnv(checked === true)
                  setSecret('')
                  setNotice('')
                }}
              />
              {t('codexProviders.byEnv', 'Read the API key from a host environment variable')}
            </label>
            {byEnv ? (
              <Input
                key="variable"
                aria-label={t('codexProviders.variable', 'Environment variable name')}
                value={variable}
                placeholder={t('codexProviders.envExample', 'PROVIDER_API_KEY')}
                spellCheck={false}
                onChange={(event) => setVariable(event.target.value)}
              />
            ) : (
              <Input
                key="secret"
                type="password"
                autoComplete="off"
                aria-label={t('codexProviders.key', 'API key')}
                value={secret}
                spellCheck={false}
                onChange={(event) => setSecret(event.target.value)}
                placeholder={
                  provider && !provider.apiKeyEnv
                    ? t('codexProviders.replace', 'Saved API key · enter to replace')
                    : t('codexProviders.secure', 'API key · stored encrypted on the host')
                }
              />
            )}
          </div>
          <label className="grid gap-1">
            {t('codexProviders.defaultModel', 'Default model ID')}
            <Input
              value={model}
              spellCheck={false}
              onChange={(event) => setModel(event.target.value)}
            />
          </label>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span>{t('codexProviders.models', 'Model IDs, one per line')}</span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={provider?.enabled === false}
                onClick={() => void update('models')}
              >
                {t('codexProviders.import', 'Import models')}
              </Button>
            </div>
            <Textarea
              aria-label={t('codexProviders.models', 'Model IDs, one per line')}
              value={models}
              className="max-h-32"
              variant="code"
              spellCheck={false}
              onChange={(event) => setModels(event.target.value)}
            />
          </div>
          <CodexModelCapabilities
            models={available}
            capabilities={capabilities}
            setCapabilities={setCapabilities}
          />
          <DialogDisclosure
            variant="plain"
            label={t('codexProviders.sharing', 'Personal instructions and skills')}
          >
            <div className="space-y-2">
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={instructions}
                  onCheckedChange={(checked) => setInstructions(checked === true)}
                />
                {t('codexProviders.instructions', 'Share my personal AGENTS.md')}
              </label>
              <label className="flex items-center gap-2">
                <Checkbox
                  checked={skills}
                  onCheckedChange={(checked) => setSkills(checked === true)}
                />
                {t('codexProviders.skills', 'Share my personal skills')}
              </label>
              <p className="text-muted-foreground">
                {t(
                  'codexProviders.shareWarning',
                  'Shared instructions and skills may be sent to this provider. Sessions and credentials remain separate.'
                )}
              </p>
            </div>
          </DialogDisclosure>
          {provider ? (
            <div className="space-y-1">
              <div className="select-text break-all text-muted-foreground">
                {t('codexProviders.providerId', 'Provider ID')}{' '}
                <span className="font-mono">{id}</span>
              </div>
              {directory ? (
                <div className="select-text break-all font-mono">{directory}</div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => void update('directory')}
                >
                  {t('codexProviders.directory', 'Show provider directory')}
                </Button>
              )}
            </div>
          ) : null}
        </fieldset>
        {pending ? (
          <p role="status" className="text-xs text-muted-foreground">
            {t('codexProviders.wait', 'Waiting for the host…')}
          </p>
        ) : notice ? (
          <p role="status" className="text-xs text-muted-foreground">
            {notice}
          </p>
        ) : null}
        {error ? <DialogError>{error}</DialogError> : null}
        <DialogFooter
          start={
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !model.trim() || provider?.enabled === false}
              onClick={() => void update('test')}
            >
              {t('codexProviders.test', 'Test connection')}
            </Button>
          }
        >
          <DialogCancel />
          <Button size="sm" disabled={busy} onClick={() => void update('save')}>
            {t('settings.agents.save', 'Save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
