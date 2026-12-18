import { useEffect, useId, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ProfileError, profileErrorMessage, ProfileField } from './CodexProfileFields'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { CodexProfileModelFields } from './CodexProfileModelFields'
import { useTranslate } from '@/i18n/use-translate'
import type { AgentLaunchSettingsOwner } from '@/runtime/agent-launch-settings/agent-launch-settings-transport'
import { runCodexProfileTool } from '@/runtime/agent-launch-settings/codex-profile-settings-transport'
import {
  MAX_CODEX_MODELS,
  codexProfileModels,
  parseCodexProfile,
  type CodexProfile
} from '../../../../../../shared/agent-accounts/codex/codex-profiles'
import type {
  CodexProfileToolRequest,
  CodexProfileToolFailure
} from '../../../../../../shared/agent-accounts/codex/codex-profile-tools'

type Source = 'managed' | 'link' | 'create'

function modelIds(value: string): string[] {
  return [...new Set(value.split(/[\s,，]+/).filter(Boolean))]
}

export function CodexProfileForm({
  owner,
  editor,
  profiles,
  pending,
  cancel,
  save,
  failure
}: {
  owner: AgentLaunchSettingsOwner | null
  editor: { profile: CodexProfile; create: boolean }
  profiles: readonly CodexProfile[]
  pending: boolean
  cancel: () => void
  save: (profile: CodexProfile) => void
  failure: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const [draft, setDraft] = useState(editor.profile)
  const [source, setSource] = useState<Source>(draft.linked ? 'link' : 'managed')
  const [path, setPath] = useState('')
  const [provider, setProvider] = useState('relay')
  const [modelText, setModelText] = useState(() => codexProfileModels(draft).join(', '))
  const [attempted, setAttempted] = useState(false)
  const [toolFailure, setToolFailure] = useState<CodexProfileToolFailure | null>(null)
  const [working, setWorking] = useState(!!draft.linked)
  const [reviewed, setReviewed] = useState(false)
  const sourceId = useId()
  const example = (value: string) =>
    t('settings.agents.codexProfiles.example', 'e.g. {{value}}', { value })
  const busy = pending || working
  const message = toolFailure ? profileErrorMessage(toolFailure, path, t) : false
  const pathError = editor.create && source !== 'managed' && toolFailure?.problem === 'directory'
  const models = modelIds(modelText)
  const model = models.includes(draft.model) ? draft.model : (models[0] ?? '')
  const parsed = parseCodexProfile(
    { ...draft, model, models },
    profiles.filter(({ id }) => editor.create || id !== draft.id)
  )
  const invalid = attempted && 'problem' in parsed ? parsed.problem : null
  const sameProvider =
    !editor.create &&
    editor.profile.baseUrl === draft.baseUrl &&
    editor.profile.apiKeyEnv === draft.apiKeyEnv &&
    editor.profile.linked?.binding === draft.linked?.binding
  const linked = source === 'link'
  const canSave = !busy && (!linked || reviewed) && (source !== 'create' || !!path.trim())
  useEffect(() => {
    const saved = editor.profile
    if (!saved.linked) {
      return
    }
    let current = true
    void runCodexProfileTool(owner, { action: 'read', id: saved.id }).then((result) => {
      if (!current) {
        return
      }
      setWorking(false)
      if (!('profile' in result)) {
        setToolFailure('problem' in result ? result : { problem: 'directory' })
        return
      }
      const { profile } = result
      const model = saved.model === saved.linked?.configModel ? profile.model : saved.model
      setPath(result.path)
      setDraft({ ...profile, name: saved.name, model })
      setModelText([...new Set([model, profile.model, ...codexProfileModels(saved)])].join(', '))
      setReviewed(true)
    })
    return () => {
      current = false
    }
  }, [editor, owner])

  const changeSource = (next: string) => {
    if (next !== 'managed' && next !== 'link' && next !== 'create') {
      return
    }
    setToolFailure(null)
    setAttempted(false)
    setSource(next)
    setDraft({ ...editor.profile, name: draft.name })
    setModelText('')
    setReviewed(false)
  }
  const tool = async (request: CodexProfileToolRequest) => {
    setWorking(true)
    setToolFailure(null)
    const result = await runCodexProfileTool(owner, request)
    setWorking(false)
    if ('problem' in result) {
      setToolFailure(result)
      return null
    }
    return result
  }
  const inspect = async () => {
    const result = await tool({ action: 'inspect', path })
    if (!result || !('profile' in result)) {
      return
    }
    setPath(result.path)
    setDraft({ ...result.profile, name: draft.name.trim() || result.profile.name })
    setModelText(result.profile.model)
    setReviewed(true)
  }
  const fetchModels = async () => {
    if (!sameProvider) {
      return
    }
    const result = await tool({
      action: 'models',
      id: draft.id,
      baseUrl: draft.baseUrl,
      apiKeyEnv: draft.apiKeyEnv,
      binding: draft.linked?.binding
    })
    if (!result || !('models' in result)) {
      return
    }
    const merged = new Set([...models, ...result.models])
    setModelText([...merged].slice(0, Math.max(MAX_CODEX_MODELS, models.length)).join(', '))
  }
  const submit = async () => {
    if (!canSave) {
      return
    }
    setAttempted(true)
    if ('problem' in parsed) {
      return
    }
    const { profile } = parsed
    if (editor.create && source !== 'managed') {
      const result = await tool(
        source === 'create'
          ? {
              action: 'create',
              path,
              model,
              provider: provider.trim(),
              baseUrl: profile.baseUrl,
              apiKeyEnv: profile.apiKeyEnv
            }
          : { action: 'link', path, binding: profile.linked!.binding }
      )
      if (!result || !('profile' in result)) {
        return
      }
      const next = { ...result.profile, name: profile.name, model, models: profile.models }
      setDraft(next)
      setSource('link')
      setPath(result.path)
      setReviewed(true)
      save(next)
      return
    }
    save(profile)
  }
  const browse = async () => {
    try {
      const picked = await window.api.shell.pickDirectory({})
      if (picked) {
        setPath(picked)
        setReviewed(false)
        setToolFailure(null)
      }
    } catch {
      setToolFailure({ problem: 'directory' })
    }
  }
  return (
    <form
      data-settings-row=""
      className="space-y-3 py-3"
      aria-busy={busy}
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !event.defaultPrevented &&
          event.target instanceof Node &&
          event.currentTarget.contains(event.target) &&
          !event.nativeEvent.isComposing &&
          !busy
        ) {
          event.stopPropagation()
          cancel()
        }
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        {editor.create ? (
          <div className="space-y-2">
            <Label htmlFor={sourceId}>
              {t('settings.agents.codexProfiles.source', 'Configuration source')}
            </Label>
            <Select value={source} onValueChange={changeSource} disabled={busy}>
              <SelectTrigger id={sourceId} size="sm" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="managed">
                  {t('settings.agents.codexProfiles.managed', 'Managed by OrcaX')}
                </SelectItem>
                <SelectItem value="link">
                  {t('settings.agents.codexProfiles.link', 'Link an existing directory')}
                </SelectItem>
                <SelectItem value="create">
                  {t('settings.agents.codexProfiles.create', 'Create an independent directory')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <ProfileField
          autoFocus
          label={t('settings.agents.codexProfiles.name', 'Profile name')}
          value={draft.name}
          placeholder={t('settings.agents.codexProfiles.placeholder', 'Relay A')}
          onChange={(name) => setDraft({ ...draft, name })}
          error={
            invalid === 'duplicate'
              ? t('settings.agents.codexProfiles.duplicate', 'Choose a different name.')
              : invalid === 'name' &&
                t(
                  'settings.agents.codexProfiles.invalidName',
                  'Enter a name of up to 64 characters.'
                )
          }
        />
        {source !== 'managed' ? (
          <div className="space-y-2">
            {editor.create ? (
              <ProfileField
                label={t(
                  'settings.agents.codexProfiles.directory',
                  'Codex home on the execution host'
                )}
                value={path}
                placeholder={example('~/.codex_gorilla')}
                onChange={(value) => {
                  setPath(value)
                  setReviewed(false)
                  setToolFailure(null)
                }}
                error={pathError && message}
              />
            ) : (
              <p className="text-xs text-muted-foreground wrap-anywhere">{path}</p>
            )}
            {linked && editor.create ? (
              <div className="flex flex-wrap gap-2">
                {!owner ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => void browse()}>
                    {t('settings.agents.codexProfiles.browse', 'Choose directory…')}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!path.trim()}
                  onClick={() => void inspect()}
                >
                  {t('settings.agents.codexProfiles.read', 'Read configuration')}
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {t(
                'settings.agents.codexProfiles.hint',
                'Shares configuration and history with the CLI. Removing the profile keeps all files. Only link directories whose hooks and tools you trust.'
              )}
            </p>
          </div>
        ) : null}
        {source === 'create' ? (
          <ProfileField
            label={t('settings.agents.codexProfiles.provider', 'Provider ID')}
            value={provider}
            placeholder={example('gorilla')}
            onChange={setProvider}
            error={false}
          />
        ) : null}
        {linked ? (
          reviewed && draft.linked ? (
            <div className="space-y-1 rounded-md border p-3 text-xs wrap-anywhere">
              <p className="font-medium">
                {draft.linked.provider} · {draft.linked.configModel}
              </p>
              <p className="text-muted-foreground">{draft.baseUrl}</p>
              <p className="text-muted-foreground">
                {draft.apiKeyEnv ||
                  t('settings.agents.codexProfiles.keyFile', '{{key}} in {{file}}', {
                    key: 'OPENAI_API_KEY',
                    file: 'auth.json'
                  })}
              </p>
            </div>
          ) : null
        ) : (
          <>
            <ProfileField
              label={t('settings.agents.codexProfiles.url', 'Provider base URL')}
              value={draft.baseUrl}
              placeholder={example('https://api.example.com/v1')}
              onChange={(baseUrl) => setDraft({ ...draft, baseUrl })}
              error={
                invalid === 'baseUrl' &&
                t(
                  'settings.agents.codexProfiles.invalidUrl',
                  'Use HTTPS or local HTTP. Omit /responses, credentials and query parameters.'
                )
              }
            />
            <ProfileField
              label={t('settings.agents.codexProfiles.key', 'API key environment variable')}
              value={draft.apiKeyEnv}
              placeholder={example('RELAY_API_KEY')}
              description={t(
                'settings.agents.codexProfiles.secret',
                'Set the key on the execution host. Enter only the variable name here.'
              )}
              onChange={(apiKeyEnv) => setDraft({ ...draft, apiKeyEnv })}
              error={
                invalid === 'apiKeyEnv' &&
                t(
                  'settings.agents.codexProfiles.invalidKey',
                  'Use a dedicated uppercase name ending in _API_KEY, such as RELAY_API_KEY.'
                )
              }
            />
          </>
        )}
        {!linked || reviewed ? (
          <CodexProfileModelFields
            models={models}
            model={model}
            modelText={modelText}
            busy={busy}
            invalid={invalid === 'model' || invalid === 'models'}
            onChange={setModelText}
            onDefault={(next) => setDraft({ ...draft, model: next })}
            fetchModels={sameProvider ? fetchModels : undefined}
          />
        ) : null}
        {!editor.create && editor.profile.baseUrl !== draft.baseUrl ? (
          <p className="text-xs text-muted-foreground" role="status">
            {t(
              'settings.agents.codexProfiles.changedEndpoint',
              'When restarted, existing sessions will send their history and the configured key to this new address.'
            )}
          </p>
        ) : null}
      </fieldset>
      {message && !pathError ? <ProfileError message={message} /> : null}
      {failure}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={cancel}>
          {t('common.cancel', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={!canSave}>
          {t('common.save', 'Save')}
        </Button>
      </div>
    </form>
  )
}
