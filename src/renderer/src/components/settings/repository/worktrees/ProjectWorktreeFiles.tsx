import { useId, useState } from 'react'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../../../shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import type {
  MemberSparsePreset,
  Project,
  ProjectMember,
  ProjectUpdateArgs
} from '../../../../../../shared/project/project-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { memberWorktreePath } from '../../../../../../shared/workspace/member-worktree-path'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { SettingsRow } from '../../form-controls/SettingsFormControls'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { SparsePresetList, SparsePresetSettingsSection } from './SparsePresetSettingsSection'
import { SharedPathsSettings, WorktreeSymlinksSection } from './WorktreeSymlinksSection'
import { worktreeSettingsMembers } from './worktree-settings-members'

type Props = {
  repo: Repo
  project?: Project | null
  updateProject?: (id: string, updates: ProjectUpdateArgs['updates']) => Promise<unknown> | void
  updateRepo: (id: string, updates: Partial<Repo>) => void
  showPaths?: boolean
  showPresets?: boolean
}

export function ProjectWorktreeFiles({
  repo,
  project,
  updateProject,
  updateRepo,
  showPaths = true,
  showPresets = true
}: Props): React.JSX.Element | null {
  const t = useTranslate()
  const labelId = useId()
  const folder = isFolderRepo(repo)
  const members = updateProject ? worktreeSettingsMembers(repo, project) : []
  const [selection, setSelection] = useState<string>()
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string>()
  const selected =
    members.find((entry) => entry.id === selection) ??
    (folder || selection !== '' ? members[0] : undefined)
  const host = getRepoExecutionHostId(repo)
  const linkedPath = useAppStoreKey('repos', (repos) =>
    selected?.repoId && host === LOCAL_EXECUTION_HOST_ID
      ? repos.find((item) => item.id === selected.repoId && getRepoExecutionHostId(item) === host)
          ?.path
      : undefined
  )
  if ((!showPaths && !showPresets) || (folder && !selected)) {
    return null
  }
  const source =
    linkedPath ??
    (host === LOCAL_EXECUTION_HOST_ID && selected?.sourceHostId === host
      ? selected.sourcePath
      : undefined)
  const presets = selected?.sparsePresets ?? []
  const persist = async (
    patch: Pick<ProjectMember, 'worktreeSharedPaths' | 'sparsePresets'>
  ): Promise<void> => {
    if (!project || !selected || !updateProject || saving) {
      throw new Error(
        t('settings.project.members.saveFailed', 'Could not save project members. Try again.')
      )
    }
    setSaving(true)
    setError(undefined)
    const saveMember = async (): Promise<void> => {
      const current = project.members ?? []
      const changed = { ...selected, ...patch }
      const next = current.some((member) => member.id === selected.id)
        ? current.map((member) => (member.id === selected.id ? changed : member))
        : [changed, ...current]
      if ((await updateProject(project.id, { members: next })) === false) {
        throw new Error(
          t('settings.project.members.saveFailed', 'Could not save project members. Try again.')
        )
      }
    }
    await saveMember().finally(() => setSaving(false))
  }
  return (
    <>
      {members.length > 0 && (
        <SettingsGroup>
          <SettingsRow
            labelId={labelId}
            label={t('settings.project.worktrees.member', 'Member repository')}
            description={t(
              'settings.project.worktrees.scope',
              'Applies to new worktrees in this project.'
            )}
            control={
              <Select
                value={selected ? `member:${selected.id}` : 'single'}
                disabled={saving || editing}
                onValueChange={(value) => {
                  setSelection(value === 'single' ? '' : value.slice('member:'.length))
                  setError(undefined)
                }}
              >
                <SelectTrigger size="sm" aria-labelledby={labelId} className="min-w-0 max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {members.map((member) => (
                    <SelectItem key={member.id} value={`member:${member.id}`}>
                      {member.displayName}
                    </SelectItem>
                  ))}
                  {!folder && (
                    <SelectItem value="single">
                      {t('settings.project.worktrees.single', 'Single-repository checkout')}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            }
          />
        </SettingsGroup>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {showPaths &&
        !repo.connectionId &&
        (selected ? (
          <SharedPathsSettings
            key={`paths:${selected.id}`}
            repo={repo}
            suggestionRoot={source}
            paths={selected.worktreeSharedPaths}
            disabled={saving}
            normalizePath={memberWorktreePath}
            onChange={(worktreeSharedPaths) => {
              void persist({ worktreeSharedPaths }).catch((reason: unknown) =>
                setError(reason instanceof Error ? reason.message : String(reason))
              )
            }}
          />
        ) : (
          <WorktreeSymlinksSection repo={repo} updateRepo={updateRepo} />
        ))}
      {showPresets &&
        (selected ? (
          <SparsePresetList
            key={`presets:${selected.id}`}
            repoRootPath={source}
            presets={presets}
            disabled={saving}
            onEditingChange={setEditing}
            savePreset={async ({ id, name, directories }) => {
              const prior = id ? presets.find((item) => item.id === id) : undefined
              if (id && !prior) {
                throw new Error(
                  t('sparsePreset.saveFailed', 'Could not save the preset. Try again.')
                )
              }
              const now = Date.now()
              const saved: MemberSparsePreset = {
                id: id ?? createNonSecureContextUuid(),
                name,
                directories: directories.map((dir) => {
                  const path = memberWorktreePath(dir)
                  if (!path) {
                    throw new Error(
                      t(
                        'settings.project.worktrees.invalidPath',
                        'Enter a relative path inside this repository.'
                      )
                    )
                  }
                  return path
                }),
                createdAt: prior?.createdAt ?? now,
                updatedAt: now
              }
              await persist({
                sparsePresets: [saved, ...presets.filter((item) => item.id !== saved.id)]
              })
              return saved
            }}
            removePreset={(id) =>
              persist({ sparsePresets: presets.filter((item) => item.id !== id) })
            }
          />
        ) : (
          <SparsePresetSettingsSection repoId={repo.id} onEditingChange={setEditing} />
        ))}
    </>
  )
}
