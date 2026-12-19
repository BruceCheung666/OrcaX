import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { ChevronDown, ChevronRight, GitBranch } from 'lucide-react'
import {
  projectResources,
  type WorkspaceResourceChoice
} from '../../../../../shared/workspace/workspace'
import { workspaceNamingIssue } from '../../../../../shared/workspace/naming/workspace-directory'
import { WorkspaceNamingFields } from './WorkspaceNamingFields'
import { useWorkspaceNamePreview } from './use-workspace-name-preview'
import { WorkspaceTemplates } from './WorkspaceTemplates'
import { WorkspaceResourceFields } from './WorkspaceResourceFields'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { ipcOrRuntimeTargetForHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { getRepoExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useTranslate } from '@/i18n/use-translate'
import {
  clearComposerMemberBaseBranches,
  getComposerMemberDraft,
  setComposerMemberBaseBranch,
  setComposerWorkspacePlan,
  subscribeComposerMemberBaseBranches
} from './composer-member-base-branches-draft'

type ComposerMemberBaseBranchesSectionProps = {
  projectId: string | null | undefined
  repoId: string
  executionHostId?: string | null
  isVm: boolean
  name?: string
  branchNameOverride?: string
  onInvalidChange?: (invalid: boolean) => void
}

export function ComposerMemberBaseBranchesSection({
  projectId,
  repoId,
  executionHostId,
  isVm,
  name = '',
  branchNameOverride,
  onInvalidChange
}: ComposerMemberBaseBranchesSectionProps): React.JSX.Element | null {
  const t = useTranslate()
  const projects = useAppStoreKey('projects')
  const setups = useAppStoreKey('projectHostSetups')
  const repos = useAppStoreKey('repos')

  const resolvedProject = useMemo(() => {
    if (projectId) {
      return projects.find((entry) => entry.id === projectId) ?? null
    }
    const setup = setups.find(
      (entry) =>
        entry.repoId === repoId &&
        (!executionHostId || !entry.hostId || entry.hostId === executionHostId)
    )
    return setup ? (projects.find((entry) => entry.id === setup.projectId) ?? null) : null
  }, [projectId, repoId, executionHostId, projects, setups])

  const anchorRepo = useMemo(
    () =>
      repos.find(
        (entry) =>
          entry.id === repoId &&
          (!executionHostId || getRepoExecutionHostId(entry) === executionHostId)
      ),
    [repos, repoId, executionHostId]
  )

  const hostId = anchorRepo && getRepoExecutionHostId(anchorRepo)
  const selectable =
    !isVm && !!hostId && !hostId.startsWith('ssh:') && !!ipcOrRuntimeTargetForHostId(hostId)
  const resources = useMemo(() => {
    if (!resolvedProject?.members?.length || !anchorRepo) {
      return []
    }
    const all = projectResources(resolvedProject, anchorRepo)
    if (
      !isFolderRepo(anchorRepo) &&
      all.length <= 1 &&
      resolvedProject.config?.workspaceMode !== 'managed'
    ) {
      return []
    }
    return selectable ? all : all.filter((entry) => entry.kind === 'git')
  }, [resolvedProject, anchorRepo, selectable])

  const activeProjectId = resolvedProject?.id ?? null
  const [expanded, setExpanded] = useState(false)
  const drafts = useSyncExternalStore(
    subscribeComposerMemberBaseBranches,
    () => getComposerMemberDraft(activeProjectId),
    () => getComposerMemberDraft(null)
  )
  useEffect(
    () => () => clearComposerMemberBaseBranches(activeProjectId),
    [activeProjectId, executionHostId, repoId]
  )

  const managed =
    !!resolvedProject?.isStandalone || resolvedProject?.config?.workspaceMode === 'managed'
  const canName = selectable && !!activeProjectId && (managed || resources.length > 0)
  const preview = useWorkspaceNamePreview(
    canName ? hostId : undefined,
    name,
    drafts.workspacePlan?.directory,
    activeProjectId ?? undefined,
    repoId
  )
  const invalid = canName && workspaceNamingIssue(drafts.workspacePlan, preview) !== null
  useEffect(() => {
    onInvalidChange?.(invalid)
    return () => onInvalidChange?.(false)
  }, [invalid, onInvalidChange])

  if (!activeProjectId || (!canName && resources.length === 0)) {
    return null
  }

  const choices: WorkspaceResourceChoice[] =
    drafts.workspacePlan?.resources ?? resources.map(({ id }) => ({ resourceId: id }))
  const selected = new Map(choices.map((choice) => [choice.resourceId, choice]))
  const count = resources.filter((entry) => selected.has(entry.id)).length
  const overrideCount = choices.filter(
    (entry) =>
      entry.sparsePresetId ||
      entry.branch ||
      entry.baseRef ||
      drafts.memberBaseBranches?.[entry.resourceId]
  ).length
  const update = (resourceId: string, choice?: WorkspaceResourceChoice): void => {
    const next = new Map(selected)
    if (choice) {
      next.set(resourceId, choice)
    } else {
      next.delete(resourceId)
    }
    setComposerWorkspacePlan(
      activeProjectId,
      resources.flatMap(({ id }) => next.get(id) ?? [])
    )
  }

  const naming = canName && anchorRepo && (
    <WorkspaceNamingFields
      naming={drafts.workspacePlan}
      preview={preview}
      showBranch={isFolderRepo(anchorRepo) && resources.some((member) => member.kind === 'git')}
      onChange={(next) =>
        setComposerWorkspacePlan(activeProjectId, drafts.workspacePlan?.resources, next)
      }
    />
  )
  if (resources.length === 0) {
    return naming || null
  }
  const memberBranches = new Map(
    preview?.memberBranches?.map(({ resourceId, branch }) => [resourceId, branch])
  )
  return (
    <>
      {naming}
      <div className="rounded-lg border border-border bg-muted/20">
        <Button
          type="button"
          variant="ghost"
          size="toolbar"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          className="w-full justify-between"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            {expanded ? (
              <ChevronDown className="size-3.5 shrink-0" />
            ) : (
              <ChevronRight className="size-3.5 shrink-0" />
            )}
            <GitBranch className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {selectable
                ? t('newWorkspace.memberBaseBranches.resources', 'Resources')
                : t('newWorkspace.memberBaseBranches.title', 'Member base branches ({{count}})', {
                    count
                  })}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2 text-2xs font-normal text-muted-foreground">
            {overrideCount > 0
              ? t('newWorkspace.memberBaseBranches.overrideCount', '{{count}} overridden', {
                  count: overrideCount
                })
              : !selectable
                ? t('newWorkspace.memberBaseBranches.usingDefaults', 'Project defaults')
                : null}
            {selectable && (
              <span className="rounded-full border bg-background px-2 py-0.5 tabular-nums text-foreground">
                {t('newWorkspace.memberBaseBranches.selected', '{{count}} of {{total}}', {
                  count,
                  total: resources.length
                })}
              </span>
            )}
          </span>
        </Button>
        {expanded && (
          <div className="max-h-56 space-y-1.5 overflow-y-auto border-t px-2.5 py-2 scrollbar-sleek">
            {selectable && resolvedProject && anchorRepo && (
              <WorkspaceTemplates
                project={resolvedProject}
                hostId={getRepoExecutionHostId(anchorRepo)}
                resources={resources}
                choices={choices}
              />
            )}
            {resources.map((member) => {
              const choice = selected.get(member.id)
              return (
                <div
                  key={member.id}
                  className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <label className="flex min-w-0 flex-1 basis-40 items-start gap-2 text-xs font-medium wrap-anywhere">
                    {selectable && (
                      <Checkbox
                        aria-label={t(
                          'newWorkspace.memberBaseBranches.include',
                          'Include {{name}}',
                          {
                            name: member.displayName
                          }
                        )}
                        checked={Boolean(choice)}
                        onCheckedChange={(checked) =>
                          update(
                            member.id,
                            checked === true ? { resourceId: member.id } : undefined
                          )
                        }
                      />
                    )}
                    <span
                      className={choice ? undefined : 'text-muted-foreground'}
                      title={member.sourcePath ?? member.displayName}
                    >
                      {member.displayName}
                    </span>
                  </label>
                  <div
                    className={selectable ? 'min-w-0 flex-1 basis-52' : 'min-w-0 flex-1 basis-40'}
                  >
                    <WorkspaceResourceFields
                      member={member}
                      baseOnly={!selectable}
                      branchPlaceholder={
                        drafts.workspacePlan?.branch ||
                        branchNameOverride ||
                        memberBranches.get(member.id) ||
                        preview?.branch
                      }
                      choice={
                        selectable
                          ? choice
                          : {
                              resourceId: member.id,
                              baseRef: drafts.memberBaseBranches?.[member.id]
                            }
                      }
                      onChange={(next) =>
                        selectable
                          ? update(member.id, next)
                          : setComposerMemberBaseBranch(
                              activeProjectId,
                              member.id,
                              next.baseRef ?? ''
                            )
                      }
                    />
                  </div>
                </div>
              )
            })}
            {count === 0 && (
              <p className="text-xs text-muted-foreground">
                {t(
                  'newWorkspace.memberBaseBranches.empty',
                  'No repositories or shared folders selected.'
                )}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  )
}
