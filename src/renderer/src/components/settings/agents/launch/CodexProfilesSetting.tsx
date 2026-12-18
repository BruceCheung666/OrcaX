import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import type { AgentLaunchSettingsOwner } from '@/runtime/agent-launch-settings/agent-launch-settings-transport'
import { CodexProfileForm } from './CodexProfileForm'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import {
  MAX_CODEX_PROFILES,
  type CodexProfile,
  type CodexProfileMutation
} from '../../../../../../shared/agent-accounts/codex/codex-profiles'
import { SettingsGroup, SettingsGroupScrollRows } from '../../section-layout/SettingsGroup'
import { SettingsRow } from '../../form-controls/SettingsFormControls'

type Editor = { profile: CodexProfile; create: boolean }
type Props = {
  owner: AgentLaunchSettingsOwner | null
  profiles: readonly CodexProfile[]
  mutate: (mutation: CodexProfileMutation) => Promise<void>
}

export function CodexProfilesSetting({ profiles, mutate, owner }: Props): React.JSX.Element {
  const t = useTranslate()
  const [editor, setEditor] = useState<Editor | null>(null)
  const [remove, setRemove] = useState<CodexProfile | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const title = t('settings.agents.codexProfiles.title', 'Codex profiles')
  const failure = failed ? (
    <p role="alert" className="text-xs text-destructive">
      {t(
        'settings.agents.saveFailed',
        'Couldn’t save agent settings. Check the host connection and try again.'
      )}
    </p>
  ) : null
  const close = () => {
    setEditor(null)
    setRemove(null)
    setFailed(false)
  }
  const write = async (mutation: CodexProfileMutation) => {
    if (pending) {
      return
    }
    setPending(true)
    setFailed(false)
    try {
      await mutate(mutation)
      close()
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  const add = () =>
    setEditor({
      create: true,
      profile: { id: createNonSecureContextUuid(), name: '', baseUrl: '', model: '', apiKeyEnv: '' }
    })
  return (
    <div id="agents-codex-profiles">
      <SettingsGroup
        title={title}
        description={t(
          'settings.agents.codexProfiles.description',
          'Choose a Responses API provider in New agent. Each profile has its own history. Codex keeps using your selected ChatGPT account.'
        )}
        wrapAction
        action={
          <Button
            variant="outline"
            size="sm"
            onClick={add}
            disabled={!!editor || profiles.length >= MAX_CODEX_PROFILES}
          >
            <Plus className="size-4" />
            {t('settings.agents.codexProfiles.add', 'Add profile')}
          </Button>
        }
      >
        {editor ? (
          <CodexProfileForm
            editor={editor}
            owner={owner}
            profiles={profiles}
            pending={pending}
            failure={failure}
            cancel={close}
            save={(profile) =>
              void write({ type: 'save-codex-profile', create: editor.create, profile })
            }
          />
        ) : null}
        {profiles.length ? (
          <SettingsGroupScrollRows rowCount={profiles.length} label={title}>
            {profiles.map((profile) => (
              <SettingsRow
                key={profile.id}
                label={<span className="break-all">{profile.name}</span>}
                description={
                  <span className="wrap-anywhere">
                    {profile.linked
                      ? t('settings.agents.codexProfiles.linked', 'Linked directory')
                      : t('settings.agents.codexProfiles.managed', 'Managed by OrcaX')}
                    {' · '}
                    {profile.model} · {profile.baseUrl}
                  </span>
                }
                control={
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!!editor}
                      onClick={() => setEditor({ profile, create: false })}
                    >
                      {t('settings.agents.codexProfiles.edit', 'Edit')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={!!editor}
                      onClick={() => setRemove(profile)}
                    >
                      {t('common.delete', 'Delete')}
                    </Button>
                  </div>
                }
              />
            ))}
          </SettingsGroupScrollRows>
        ) : null}
      </SettingsGroup>
      <Dialog
        open={!!remove}
        onOpenChange={(open) => {
          if (!open && !pending) {
            close()
          }
        }}
      >
        <DialogContent surface="security">
          <DialogHeader>
            <DialogTitle>
              {t('settings.agents.codexProfiles.deleteTitle', 'Delete “{{name}}”?', {
                name: remove?.name ?? ''
              })}
            </DialogTitle>
            <DialogDescription>
              {t(
                'settings.agents.codexProfiles.deleteDescription',
                'History stays on this host. You won’t be able to restart sessions that use this profile.'
              )}
            </DialogDescription>
          </DialogHeader>
          {failure}
          <DialogFooter>
            <Button variant="ghost" disabled={pending} onClick={close}>
              {t('common.cancel', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => remove && void write({ type: 'remove-codex-profile', id: remove.id })}
            >
              {t('common.delete', 'Delete')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
