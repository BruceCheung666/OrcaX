import { useId, useState } from 'react'
import { getRepoExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { isCodeCommitRegion } from '../../../../../../shared/git/remotes/codecommit-endpoint'
import {
  isCodeCommitProfile,
  normalizeCodeCommitSettings
} from '../../../../../../shared/git/remotes/codecommit-settings'
import type { Project } from '../../../../../../shared/project/project-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Button } from '../../../ui/button'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { AwsBrandIcon } from '../project/SecretProviderIcons'
import type { RepositoryPaneRepoUpdate } from '../repository-pane-repo-update'
import { codeCommitEntry } from './repository-forge-search'

type Props = {
  repo: Repo
  project?: Project | null
  updateRepo: (id: string, updates: RepositoryPaneRepoUpdate) => void | Promise<boolean>
  forceVisible?: boolean
}

export function RepositoryCodeCommitSection({ repo, project, updateRepo, forceVisible }: Props) {
  const t = useTranslate()
  const repos = useAppStoreKey('repos')
  const [selectedId, setSelectedId] = useState<string>()
  const hostId = getRepoExecutionHostId(repo)
  const choices = new Map<string, Repo>()
  if (!isFolderRepo(repo)) {
    choices.set(repo.id, repo)
  }
  for (const member of project?.members ?? []) {
    if (member.kind !== 'git' || !member.repoId || choices.has(member.repoId)) {
      continue
    }
    const registered = repos.find(
      (r) => r.id === member.repoId && getRepoExecutionHostId(r) === hostId
    )
    if (registered && !isFolderRepo(registered)) {
      choices.set(registered.id, registered)
    }
  }
  const current = (selectedId && choices.get(selectedId)) || choices.values().next().value
  if (!current) {
    return null
  }
  const entry = codeCommitEntry(repo, t)
  return (
    <SearchableSetting {...entry} forceVisible={forceVisible} className="space-y-3 py-3">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <AwsBrandIcon className="h-4 w-6 text-foreground/85" />
          {entry.title}
        </div>
        <p className="text-xs text-muted-foreground">{entry.description}</p>
      </div>
      {choices.size > 1 || current.id !== repo.id ? (
        <Select value={current.id} onValueChange={setSelectedId}>
          <SelectTrigger className="w-full" aria-label={t('codeCommit.repository', 'Repository')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from(choices.values()).map((candidate) => (
              <SelectItem key={candidate.id} value={candidate.id}>
                <span className="font-medium">{candidate.displayName}</span>
                <span className="ml-2 text-xs text-muted-foreground">{candidate.path}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <CodeCommitFields key={`${hostId}:${current.id}`} repo={current} updateRepo={updateRepo} />
    </SearchableSetting>
  )
}

function CodeCommitFields({ repo, updateRepo }: Pick<Props, 'repo' | 'updateRepo'>) {
  const t = useTranslate()
  const id = useId()
  const [draft, setDraft] = useState<{ profile: string; region: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const profile = draft?.profile ?? repo.codeCommit?.profile ?? ''
  const region = draft?.region ?? repo.codeCommit?.region ?? ''
  const dirty =
    profile.trim() !== (repo.codeCommit?.profile ?? '') ||
    region.trim().toLowerCase() !== (repo.codeCommit?.region ?? '')
  const invalidProfile = Boolean(profile.trim() && !isCodeCommitProfile(profile.trim()))
  const invalidRegion = Boolean(region.trim() && !isCodeCommitRegion(region.trim().toLowerCase()))
  const disabled = saving || !dirty || invalidProfile || invalidRegion
  const automatic = t('codeCommit.automatic', 'Automatic')

  async function save() {
    if (disabled) {
      return
    }
    setSaving(true)
    setFailed(false)
    await runWithFinally(
      async () => {
        try {
          const codeCommit = normalizeCodeCommitSettings({ profile, region }) ?? null
          if ((await updateRepo(repo.id, { codeCommit })) === false) {
            setFailed(true)
          } else {
            setDraft(null)
          }
        } catch {
          setFailed(true)
        }
      },
      () => setSaving(false)
    )
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-1 basis-40 space-y-1.5">
          <Label variant="settings" htmlFor={`${id}-profile`}>
            {t('codeCommit.profile', 'AWS Profile')}
          </Label>
          <Input
            id={`${id}-profile`}
            variant="code"
            className="h-8"
            value={profile}
            placeholder={automatic}
            disabled={saving}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalidProfile}
            aria-describedby={invalidProfile ? `${id}-profile-error` : undefined}
            onChange={(event) => setDraft({ profile: event.target.value, region })}
          />
          {invalidProfile ? (
            <p id={`${id}-profile-error`} className="text-xs text-destructive">
              {t('codeCommit.invalidProfile', 'Enter an AWS CLI profile name, such as team-dev.')}
            </p>
          ) : null}
        </div>
        <div className="min-w-0 flex-1 basis-40 space-y-1.5">
          <Label variant="settings" htmlFor={`${id}-region`}>
            {t('codeCommit.region', 'AWS Region')}
          </Label>
          <Input
            id={`${id}-region`}
            variant="code"
            className="h-8"
            value={region}
            placeholder={automatic}
            disabled={saving}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalidRegion}
            aria-describedby={invalidRegion ? `${id}-region-error` : undefined}
            onChange={(event) => setDraft({ profile, region: event.target.value })}
          />
          {invalidRegion ? (
            <p id={`${id}-region-error`} className="text-xs text-destructive">
              {t('codeCommit.invalidRegion', 'Enter a region code, such as us-west-2.')}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {failed ? (
          <p role="alert" className="mr-auto text-xs text-destructive">
            {t(
              'codeCommit.saveFailed',
              'Could not save CodeCommit settings. Check the runtime version and retry.'
            )}
          </p>
        ) : null}
        {profile || region ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={saving}
            onClick={() => setDraft({ profile: '', region: '' })}
          >
            {t('codeCommit.useAutomatic', 'Use automatic settings')}
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={disabled}>
          {t('common.save', 'Save')}
        </Button>
      </div>
    </form>
  )
}
