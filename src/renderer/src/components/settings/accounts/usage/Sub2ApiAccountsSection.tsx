import { useContext, useEffect, useState } from 'react'
import { Gauge, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DelayedLoadingStatus } from '@/components/ui/DelayedLoadingStatus'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { Sub2ApiAccount } from '../../../../../../shared/agent-accounts/usage-credentials/sub2api-accounts'
import type { ProviderRateLimits } from '../../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { sub2ApiFailureLabel } from '../../../../../../shared/agent-usage/display/sub2api-display'
import { normalizeUsagePercentageDisplay } from '../../../../../../shared/agent-usage/display/usage-percentage-display'
import { Sub2ApiReadingDetails } from '../../../status-bar/usage/Sub2ApiUsage'
import { AccountProvider, ProviderDirectory, useAccountFilter } from '../account-provider'
import { AccountRowActionButton } from '../provider-account-list'
import { ACCOUNTS_SECTION_IDS } from '../accounts-search'
import { Sub2ApiAccountForm } from './Sub2ApiAccountForm'

const SECTION = ACCOUNTS_SECTION_IDS.sub2api

export function Sub2ApiAccountsSection({
  limits: provided,
  readOnly
}: {
  limits?: ProviderRateLimits | null
  readOnly: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const local = useAppStoreKey('rateLimits', (state) =>
    provided === undefined ? state.sub2api : null
  )
  const limits = provided === undefined ? local : provided
  const api = readOnly ? undefined : window.api.sub2apiAccounts
  const directory = useContext(ProviderDirectory)
  const filter = useAccountFilter('Sub2API')
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  const [saved, setSaved] = useState<Sub2ApiAccount[] | null>(null)
  const [editor, setEditor] = useState<Sub2ApiAccount | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Sub2ApiAccount | null>(null)
  const [removing, setRemoving] = useState(false)
  const [error, setError] = useState(false)
  const [reload, setReload] = useState(0)
  const readings = limits?.sub2apiAccounts ?? []
  const roster = JSON.stringify(readings.map((item) => [item.id, item.name]))
  useEffect(() => {
    if (!api) {
      return
    }
    let active = true
    void api.list().then(
      (result) => {
        if (!active) {
          return
        }
        setError(!result.ok)
        if (result.ok) {
          setSaved(result.value)
        }
      },
      () => {
        if (active) {
          setError(true)
        }
      }
    )
    return () => {
      active = false
    }
  }, [api, roster, reload])

  const open =
    !directory || directory.expanded === SECTION || directory.searchingSettings || !!filter.query
  if (!open && editor) {
    setEditor(null)
  }
  const accounts = api ? (saved ?? []) : readings.map(({ id, name }) => ({ id, name, baseUrl: '' }))
  const visible = accounts.filter((account) => filter.match(account.name, account.baseUrl))
  const openEditor = (target: Sub2ApiAccount | 'new') => {
    directory?.reveal(SECTION)
    setEditor(target)
  }
  const remove = async () => {
    if (!api || !deleting || removing) {
      return
    }
    setRemoving(true)
    try {
      const result = await api.remove(deleting.id)
      if (result.ok) {
        setSaved(result.value)
      }
      setError(!result.ok)
    } catch {
      setError(true)
    }
    setRemoving(false)
    setDeleting(null)
  }
  const retry = () => {
    setReload((value) => value + 1)
    if (limits?.usageMetadata?.failureKind === 'keychain-unavailable') {
      void appStoreActions.refreshSub2ApiRateLimits().catch(() => setError(true))
    }
  }
  const addLabel = t('sub2api.add', 'Add account')
  const problem = error || limits?.usageMetadata?.failureKind === 'keychain-unavailable'
  return (
    <AccountProvider
      id={SECTION}
      usageOnly
      name="Sub2API"
      configured={accounts.length > 0 || problem}
      limits={readings.length ? limits : null}
      count={accounts.length || undefined}
      matchedCount={visible.length}
      title={
        <span className="flex items-center gap-2">
          <Gauge className="size-4" />
          {t('sub2api.brand', 'Sub2API')}
        </span>
      }
      description={t(
        'sub2api.description',
        'Track wallets, key quotas and subscriptions across Sub2API sites.'
      )}
      headerAction={
        api &&
        !open && (
          <AccountRowActionButton
            icon={<Plus />}
            label={addLabel}
            disabled={!saved}
            onClick={() => openEditor('new')}
          />
        )
      }
      action={
        api &&
        !editor && (
          <Button variant="outline" size="sm" disabled={!saved} onClick={() => openEditor('new')}>
            <Plus />
            {addLabel}
          </Button>
        )
      }
    >
      {!api && (
        <p className="py-2 text-settings-detail text-muted-foreground">
          {t('sub2api.readOnly', 'Manage these accounts in the desktop app on the host.')}
        </p>
      )}
      {problem ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 py-2 text-xs text-destructive"
        >
          {sub2ApiFailureLabel('storage', t)}
          {api && (
            <Button size="sm" variant="outline" onClick={retry}>
              {t('sub2api.retryAction', 'Retry')}
            </Button>
          )}
        </div>
      ) : api && !saved ? (
        <DelayedLoadingStatus label={t('sub2api.loading', 'Loading accounts…')} />
      ) : null}
      {api && editor && (
        <Sub2ApiAccountForm
          key={editor === 'new' ? 'new' : editor.id}
          api={api}
          account={editor === 'new' ? undefined : editor}
          onCancel={() => setEditor(null)}
          onSaved={(accounts) => {
            setSaved(accounts)
            setEditor(null)
            setError(false)
          }}
        />
      )}
      {visible.map((account) => {
        const reading = readings.find((item) => item.id === account.id)
        if (editor && editor !== 'new' && editor.id === account.id) {
          return null
        }
        return (
          <div
            key={account.id}
            data-settings-row
            className="space-y-2 border-t border-border py-3 first:border-t-0"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium wrap-anywhere">{account.name}</p>
                {account.baseUrl && (
                  <p className="text-xs text-muted-foreground wrap-anywhere">{account.baseUrl}</p>
                )}
              </div>
              {api && (
                <div className="flex shrink-0 items-center gap-1">
                  <AccountRowActionButton
                    icon={<RefreshCw />}
                    label={t('sub2api.refresh', 'Refresh usage')}
                    pending={reading?.fetching}
                    onClick={() =>
                      void appStoreActions
                        .refreshSub2ApiRateLimits(account.id)
                        .catch(() => setError(true))
                    }
                  />
                  <AccountRowActionButton
                    icon={<Pencil />}
                    label={t('sub2api.edit', 'Edit account')}
                    disabled={!!editor}
                    onClick={() => openEditor(account)}
                  />
                  <AccountRowActionButton
                    icon={<Trash2 />}
                    label={t('sub2api.remove', 'Remove account')}
                    disabled={!!editor}
                    destructive
                    onClick={() => setDeleting(account)}
                  />
                </div>
              )}
            </div>
            {reading ? (
              <Sub2ApiReadingDetails reading={reading} display={display} />
            ) : (
              <p className="text-xs text-muted-foreground">
                {t('sub2api.unchecked', 'No reading yet')}
              </p>
            )}
          </div>
        )
      })}
      {api && deleting && (
        <Dialog
          open
          onOpenChange={(value) => {
            if (!value && !removing) {
              setDeleting(null)
            }
          }}
        >
          <DialogContent surface="security" showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{t('sub2api.removeTitle', 'Remove Sub2API account?')}</DialogTitle>
              <DialogDescription className="wrap-anywhere">
                {t(
                  'sub2api.removeHelp',
                  'Remove {{name}} and its saved key from this computer. This does not revoke the key on the site.',
                  { name: deleting.name }
                )}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" disabled={removing} onClick={() => setDeleting(null)}>
                {t('sub2api.cancel', 'Cancel')}
              </Button>
              <Button variant="destructive" disabled={removing} onClick={() => void remove()}>
                {t('sub2api.remove', 'Remove account')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </AccountProvider>
  )
}
