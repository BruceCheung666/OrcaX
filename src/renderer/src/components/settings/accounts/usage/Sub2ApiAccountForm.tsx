import { useId, useRef, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import { useFieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SecuritySurface } from '@/components/ui/security-surface'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  normalizeSub2ApiBase,
  type Sub2ApiAccount,
  type Sub2ApiAccountError,
  type Sub2ApiAccountsApi
} from '../../../../../../shared/agent-accounts/usage-credentials/sub2api-accounts'
import { sub2ApiFailureLabel } from '../../../../../../shared/agent-usage/display/sub2api-display'
import type { Sub2ApiUsage } from '../../../../../../shared/agent-usage/rate-limits/sub2api-usage'
import { Sub2ApiUsageDetails } from '../../../status-bar/usage/Sub2ApiUsage'

function errorText(error: Sub2ApiAccountError, t: Translate): string {
  switch (error) {
    case 'invalid-url':
      return t(
        'sub2api.invalidUrl',
        'Enter an HTTPS address without credentials, query or fragment. HTTP is allowed on localhost.'
      )
    case 'invalid-name':
      return t('sub2api.invalidName', 'Enter an account name without the key.')
    case 'invalid-key':
      return t('sub2api.invalidKey', 'Enter a valid API key without spaces.')
    case 'new-key':
      return t('sub2api.newKey', 'The address changed. Enter a new key for this site.')
    case 'not-found':
      return t('sub2api.notFound', 'This account no longer exists. Reopen Accounts.')
    case 'duplicate':
      return t('sub2api.duplicate', 'That name or key is already in use.')
    case 'authentication':
    case 'endpoint':
    case 'forbidden':
    case 'network':
    case 'parse':
    case 'rate-limited':
    case 'redirect':
    case 'server':
    case 'storage':
    case 'timeout':
      return sub2ApiFailureLabel(error, t)
  }
}

export function Sub2ApiAccountForm({
  account,
  api,
  onCancel,
  onSaved
}: {
  account?: Sub2ApiAccount
  api: Sub2ApiAccountsApi
  onCancel: () => void
  onSaved: (accounts: Sub2ApiAccount[]) => void
}): React.JSX.Element {
  const t = useTranslate()
  const id = useId()
  const [name, setName] = useState(account?.name ?? '')
  const [baseUrl, setBaseUrl] = useState(account?.baseUrl ?? '')
  const keyInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<'test' | 'save' | null>(null)
  const [error, setError] = useState<Sub2ApiAccountError | null>(null)
  const [tested, setTested] = useState<Sub2ApiUsage | null>(null)
  const sameSite = Boolean(account && normalizeSub2ApiBase(baseUrl) === account.baseUrl)
  const message = error && errorText(error, t)
  const nameError = useFieldError(error === 'invalid-name' && message)
  const urlError = useFieldError(error === 'invalid-url' && message)
  const keyError = useFieldError((error === 'invalid-key' || error === 'new-key') && message)
  const reset = () => {
    setError(null)
    setTested(null)
  }
  const submit = async (action: 'test' | 'save') => {
    if (busy) {
      return
    }
    reset()
    const apiKey = keyInput.current?.value.trim() ?? ''
    if (!name.trim()) {
      return setError('invalid-name')
    }
    if (!normalizeSub2ApiBase(baseUrl)) {
      return setError('invalid-url')
    }
    if (!apiKey && !sameSite) {
      return setError(account ? 'new-key' : 'invalid-key')
    }
    const draft = { id: account?.id, name, baseUrl, apiKey }
    setBusy(action)
    try {
      if (action === 'test') {
        const result = await api.test(draft)
        if (result.ok) {
          setTested(result.value)
        } else {
          setError(result.error)
        }
      } else {
        const result = await api.save(draft)
        if (result.ok) {
          onSaved(result.value)
        } else {
          setError(result.error)
        }
      }
    } catch {
      setError('storage')
    }
    setBusy(null)
  }
  return (
    <SecuritySurface>
      <form
        className="space-y-3 py-3"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          void submit('save')
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation()
            if (!busy) {
              onCancel()
            }
          }
        }}
      >
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-name`}>{t('sub2api.name', 'Account name')}</Label>
          <Input
            id={`${id}-name`}
            autoFocus
            maxLength={80}
            value={name}
            disabled={!!busy}
            onChange={(event) => {
              setName(event.target.value)
              reset()
            }}
            {...nameError.props}
          />
          {nameError.hint}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-url`}>{t('sub2api.address', 'Service address')}</Label>
          <Input
            id={`${id}-url`}
            inputMode="url"
            spellCheck={false}
            value={baseUrl}
            maxLength={2048}
            placeholder={t('sub2api.example', 'https://api.example.com')}
            disabled={!!busy}
            onChange={(event) => {
              if (keyInput.current) {
                keyInput.current.value = ''
              }
              setBaseUrl(event.target.value)
              reset()
            }}
            {...urlError.props}
          />
          {urlError.hint}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-key`}>{t('sub2api.key', 'API key')}</Label>
          <Input
            id={`${id}-key`}
            ref={keyInput}
            type="password"
            variant="code"
            autoComplete="new-password"
            spellCheck={false}
            disabled={!!busy}
            placeholder={
              sameSite ? t('sub2api.keep', 'Leave blank to keep the saved key') : undefined
            }
            onChange={reset}
            {...keyError.props}
          />
          {keyError.hint}
          {account && !sameSite && !keyError.hint && (
            <p className="text-settings-detail text-muted-foreground">{errorText('new-key', t)}</p>
          )}
          <p className="flex items-start gap-1.5 text-settings-detail text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            {t(
              'sub2api.protection',
              'Keys are encrypted on this computer and sent only to this site for usage checks.'
            )}
          </p>
        </div>
        {message && !nameError.hint && !urlError.hint && !keyError.hint && (
          <p role="alert" className="text-xs text-destructive">
            {message}
          </p>
        )}
        {tested && (
          <div role="status" className="space-y-2">
            <p className="text-xs font-medium">{t('sub2api.connected', 'Connected')}</p>
            <Sub2ApiUsageDetails usage={tested} display="used" />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!!busy}
            onClick={() => void submit('test')}
          >
            {t('sub2api.test', 'Test connection')}
          </Button>
          {busy && (
            <DelayedLoadingStatus
              label={
                busy === 'test' ? t('sub2api.testing', 'Testing…') : t('sub2api.saving', 'Saving…')
              }
            />
          )}
          <div className="ml-auto flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" disabled={!!busy} onClick={onCancel}>
              {t('sub2api.cancel', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={!!busy}>
              {t('sub2api.save', 'Save')}
            </Button>
          </div>
        </div>
      </form>
    </SecuritySurface>
  )
}
