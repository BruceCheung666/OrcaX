import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId
} from '../../../../../../shared/execution-host/execution-host'
import { mapWithConcurrencyUntilFailure } from '#shared/concurrency/map-with-concurrency'
import { normalizeRuntimePathForComparison } from '../../../../../../shared/file-access/cross-platform-path'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import type {
  Project,
  ProjectMember,
  ProjectMemberPathProbe,
  ProjectUpdateArgs
} from '../../../../../../shared/project/project-types'
import {
  projectResources,
  projectMemberRemovalGuard,
  registeredProjectResource,
  projectMembershipUpdate
} from '#shared/project/project-resources'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import { appStoreActions } from '@/store/actions'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { SearchableSetting } from '../../section-layout/SearchableSetting'
import { SETTINGS_GROUP_SCROLL_ROW_LIMIT } from '../../section-layout/SettingsGroup'
import { searchKeywords } from '../../search/settings-search-keywords'
import { ProjectMembersAddMenu } from './ProjectMembersAddMenu'
import { ProjectMemberCard } from './ProjectMemberCard'
import { probeProjectMemberPath, projectMemberTarget } from './project-member-path'

type ProjectMembersSectionProps = {
  repo: Repo
  project?: Project | null
  updateProject?: (
    projectId: string,
    updates: ProjectUpdateArgs['updates']
  ) => Promise<unknown> | void
  forceVisible?: boolean
}

export function ProjectMembersSection({
  repo,
  project,
  updateProject,
  forceVisible = false
}: ProjectMembersSectionProps): React.JSX.Element | null {
  const t = useTranslate()
  const repos = useAppStoreKey('repos')
  const [saving, setSaving] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)

  const members = useMemo(() => (project ? projectResources(project, repo) : []), [project, repo])
  const repoHostId = getRepoExecutionHostId(repo)
  const connectionId = getRepoRoutingConnectionId(repo)
  const target = projectMemberTarget(repo)
  const hostRepos = useMemo(
    () =>
      repos.filter(
        (candidate) =>
          getRepoExecutionHostId(candidate) === repoHostId &&
          getRepoRoutingConnectionId(candidate) === connectionId
      ),
    [repos, repoHostId, connectionId]
  )
  const repoByPath = useMemo(
    () => new Map(hostRepos.map((entry) => [normalizeRuntimePathForComparison(entry.path), entry])),
    [hostRepos]
  )
  const repoById = useMemo(() => new Map(hostRepos.map((r) => [r.id, r])), [hostRepos])

  const linkedRepoIds = useMemo(
    () => new Set(members.map((m) => m.repoId).filter((id): id is string => Boolean(id))),
    [members]
  )

  const linkedPaths = useMemo(
    () =>
      new Set(
        [
          ...hostRepos.filter((r) => linkedRepoIds.has(r.id)).map((r) => r.path),
          // Imported members keep their own path, which outlives the registered repository.
          ...members
            .filter((m) => !m.sourceHostId || m.sourceHostId === repoHostId)
            .flatMap((m) => m.sourcePath ?? [])
        ].map(normalizeRuntimePathForComparison)
      ),
    [hostRepos, linkedRepoIds, members, repoHostId]
  )

  const availableRepos = useMemo(
    () =>
      hostRepos.filter(
        (candidate) =>
          !candidate.workspaceProjectId &&
          !(candidate.id === repo.id && isFolderRepo(repo)) &&
          !linkedRepoIds.has(candidate.id) &&
          !linkedPaths.has(normalizeRuntimePathForComparison(candidate.path))
      ),
    [hostRepos, repo, linkedRepoIds, linkedPaths]
  )

  if (!project || !updateProject) {
    return null
  }

  const runMemberAction = (action: () => Promise<void>): void => {
    setSaving(true)
    setErrorText(null)
    void action()
      .catch((error: unknown) => setErrorText(readIpcErrorDetail(error) ?? String(error)))
      .finally(() => setSaving(false))
  }

  const persistMembers = async (nextMembers: ProjectMember[]): Promise<void> => {
    const saved = await updateProject(
      project.id,
      projectMembershipUpdate(project, repo, nextMembers)
    )
    if (saved === false) {
      throw new Error(
        t('settings.project.members.saveFailed', 'Could not save project members. Try again.')
      )
    }
  }

  const memberFromProbe = (probed: ProjectMemberPathProbe, known?: Repo): ProjectMember => {
    const member: ProjectMember = known
      ? registeredProjectResource(known, project.isStandalone)
      : {
          id: `member_${createNonSecureContextUuid()}`,
          displayName: probed.displayName,
          kind: probed.kind,
          sourcePath: probed.path,
          sourceHostId: repoHostId
        }
    if (member.kind === 'git' && !member.gitRemoteIdentity && probed.gitRemoteIdentity) {
      return { ...member, gitRemoteIdentity: probed.gitRemoteIdentity }
    }
    return member
  }

  const addFromPath = async (path: string): Promise<void> => {
    if (!target || !path) {
      return
    }
    const probed = await probeProjectMemberPath(target, path)
    const key = normalizeRuntimePathForComparison(probed.path)
    const matchingRepo = repoByPath.get(key)
    if (
      matchingRepo?.workspaceProjectId ||
      (isFolderRepo(repo) && key === normalizeRuntimePathForComparison(repo.path))
    ) {
      throw new Error(
        t(
          'settings.project.members.ownDirectory',
          'This is a project or workspace root. Choose another folder.'
        )
      )
    }
    if (linkedPaths.has(key) || (matchingRepo && linkedRepoIds.has(matchingRepo.id))) {
      toast.info(
        t('settings.project.members.alreadyLinked', '{{name}} is already in this project.', {
          name: matchingRepo?.displayName ?? probed.displayName
        })
      )
      return
    }
    const member = memberFromProbe(probed, matchingRepo)
    await persistMembers([...members, member])
    if (member.kind === 'git') {
      toast.info(
        t(
          'settings.project.members.upgradedToGit',
          'Detected a Git repository and added {{name}} as Git',
          {
            name: member.displayName
          }
        )
      )
    }
  }

  const refreshFolderRepositories = async (): Promise<void> => {
    if (!target) {
      return
    }
    const scan = await appStoreActions.scanNestedRepos(repo.path, undefined, {
      runtimeEnvironmentId: target.kind === 'environment' ? target.environmentId : null
    })
    if (!scan) {
      throw new Error(
        t('settings.project.members.scanFailed', 'Could not scan this folder for repositories.')
      )
    }
    const discovered = scan.repos.filter((entry) => {
      const key = normalizeRuntimePathForComparison(entry.path)
      const known = repoByPath.get(key)
      return (
        !linkedPaths.has(key) &&
        !known?.workspaceProjectId &&
        (!known || !linkedRepoIds.has(known.id))
      )
    })
    const candidates = await mapWithConcurrencyUntilFailure(discovered, 4, async (entry) => {
      const known = repoByPath.get(normalizeRuntimePathForComparison(entry.path))
      return known
        ? registeredProjectResource(known, project.isStandalone)
        : memberFromProbe(await probeProjectMemberPath(target, entry.path))
    })
    const added = candidates.filter((member) => member.kind === 'git')
    if (added.length === 0) {
      toast.info(
        t('settings.project.members.refreshNoneFound', 'No new repositories found in folder')
      )
      return
    }
    await persistMembers([...members, ...added])
    toast.success(
      t('settings.project.members.refreshAdded', 'Added {{count}} repositories from folder', {
        count: added.length,
        defaultValue_one: 'Added {{count}} repository from folder'
      })
    )
  }

  const saveMembers = (next: ProjectMember[]): void => runMemberAction(() => persistMembers(next))

  const sectionTitle = t('settings.project.members.title', 'Repositories & folders')
  const sectionDescription = t(
    'settings.project.members.description',
    'New workspaces include these members. Changes in linked folders are shared.'
  )

  return (
    <SearchableSetting
      title={sectionTitle}
      description={sectionDescription}
      keywords={searchKeywords(
        [
          ['auto.components.settings.repository.search.6469de5368', 'project'],
          ['settings.project.search.multiRepo', 'multi-repo'],
          ['settings.project.search.members', 'members'],
          ['settings.project.search.repositories', 'repositories'],
          ['settings.project.search.folders', 'folders']
        ],
        t
      )}
      forceVisible={forceVisible}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-0.5">
            <h3 className="text-sm font-semibold text-foreground">{sectionTitle}</h3>
            <p className="text-xs text-muted-foreground">{sectionDescription}</p>
          </div>
          <ProjectMembersAddMenu
            key={JSON.stringify([project.id, repoHostId])}
            target={target}
            projectName={project.displayName}
            saving={saving}
            availableRepos={availableRepos}
            onPickLocal={() =>
              runMemberAction(async () => {
                const path = await window.api.repos.pickFolder()
                if (path) {
                  await addFromPath(path)
                }
              })
            }
            onPickRemote={(path) => runMemberAction(() => addFromPath(path))}
            onScan={
              isFolderRepo(repo) && !repo.workspaceProjectId
                ? () => runMemberAction(refreshFolderRepositories)
                : undefined
            }
            onLink={(candidate) =>
              saveMembers([...members, registeredProjectResource(candidate, project.isStandalone)])
            }
          />
        </div>

        <div
          className={cn(
            'space-y-2.5',
            // Past five members the cards scroll under the header; the cap shows about five and a half.
            members.length > SETTINGS_GROUP_SCROLL_ROW_LIMIT &&
              'max-h-[34rem] scrollbar-sleek scrollbar-sleek-persistent overflow-y-auto overscroll-contain'
          )}
        >
          {members.map((member) => {
            const guard = projectMemberRemovalGuard(project, repo, members, member)
            const linkedRepo = member.repoId ? repoById.get(member.repoId) : undefined
            const displayPath = member.sourcePath ?? linkedRepo?.path
            const remoteCanonicalKey =
              member.gitRemoteIdentity?.canonicalKey ??
              linkedRepo?.gitRemoteIdentity?.canonicalKey ??
              undefined

            return (
              <ProjectMemberCard
                key={member.id}
                member={member}
                isAnchor={guard === 'anchor'}
                cannotRemove={guard !== null}
                isLocalProject={target?.kind === 'local'}
                displayPath={displayPath}
                remoteCanonicalKey={remoteCanonicalKey}
                saving={saving}
                onRemove={() => saveMembers(members.filter((entry) => entry.id !== member.id))}
                onUpdateDefaults={(updates) => {
                  const nextMembers = members.map((entry) =>
                    entry.id === member.id
                      ? {
                          ...entry,
                          ...(updates.defaultRemote
                            ? { defaultRemote: updates.defaultRemote }
                            : { defaultRemote: undefined }),
                          ...(updates.defaultBaseBranch
                            ? { defaultBaseBranch: updates.defaultBaseBranch }
                            : { defaultBaseBranch: undefined })
                        }
                      : entry
                  )
                  saveMembers(nextMembers)
                }}
              />
            )
          })}
        </div>

        {errorText ? (
          <p role="alert" className="wrap-anywhere text-xs text-destructive">
            {errorText}
          </p>
        ) : null}
      </div>
    </SearchableSetting>
  )
}
