import CreateWorkspaceProjectDialog from '@/components/sidebar/project-admission/menu/CreateWorkspaceProjectDialog'
import { getRepositoryPresenceSearchEntries } from '@/components/settings/repository/repository-project-presence-search'
import { ProjectSettingsSubpageView } from '@/components/settings/repository/project/ProjectSettingsSubpageView'
import { defineFixture } from '@/component-fixtures/component-fixture'
import { WorkspaceResources } from '@/components/right-sidebar/source-control/panel/WorkspaceResources'
import { makeWorktree } from '@/components/worktree-jump/worktree-jump-palette-test-fixtures'
import { WorkspacePreviewParams } from '#shared/rpc-contract/workspaces/workspace-params'
import type { Project } from '#shared/project/project-types'
import { setComposerWorkspacePlan } from '../../../lib/workspace/creation/composer-member-base-branches-draft'
import { ComposerMemberBaseBranchesSection } from './ComposerMemberBaseBranchesSection'

const repo = {
  id: 'web',
  displayName: 'web',
  path: '/projects/web',
  badgeColor: 'blue',
  addedAt: 0
}
const project: Project = {
  id: 'shop',
  displayName: 'Shop',
  sourceRepoIds: ['web'],
  badgeColor: 'blue',
  createdAt: 0,
  updatedAt: 0,
  members: [
    {
      id: 'web',
      repoId: 'web',
      kind: 'git',
      displayName: 'web',
      worktreeSharedPaths: ['.env.local', 'tools/cache'],
      sparsePresets: [
        {
          id: 'checkout',
          name: 'Checkout UI',
          directories: ['apps/checkout', 'packages/ui'],
          createdAt: 1_760_000_000_000,
          updatedAt: 1_760_000_000_000
        }
      ]
    },
    {
      id: 'api',
      sourcePath: '/projects/payments-api',
      sourceHostId: 'local',
      kind: 'git',
      displayName: 'payments-api',
      defaultBaseBranch: 'develop'
    },
    { id: 'docs', kind: 'folder', displayName: 'design docs' }
  ]
}
const store = { projects: [project], repos: [repo] }
const host = {
  ...repo,
  id: 'project',
  workspaceProjectId: project.id,
  displayName: 'Shop',
  kind: 'folder' as const,
  path: '/workspaces/mall'
}

function seedPreview(): void {
  Object.assign(window.api, {
    runtime: {
      ...window.api.runtime,
      call: async ({ params }: { params: unknown }) => {
        const plan = WorkspacePreviewParams.parse(params)
        const parent = plan.kind === 'project' ? '/workspaces' : host.path
        const directory = plan.directory ?? 'mall'
        return {
          ok: true,
          id: 'fixture',
          result: { root: `${parent}/${directory}`, directory, taken: false }
        }
      }
    }
  })
}

export const create = defineFixture({
  store: { projects: [{ ...project, isStandalone: true }], repos: [host, repo] },
  width: 480,
  setup: () => {
    seedPreview()
    setComposerWorkspacePlan(
      null,
      project.id,
      [
        { resourceId: 'web', baseRef: 'main', sparsePresetId: 'checkout' },
        { resourceId: 'api', mode: 'existing-branch', branch: 'feature/order-api' },
        { resourceId: 'docs' }
      ],
      { directory: 'order-integration', branch: 'feature/order-ui' }
    )
  },
  render: () => (
    <div className="space-y-4">
      <ComposerMemberBaseBranchesSection
        form={null}
        name="Order integration"
        projectId={project.id}
        repoId={host.id}
        isVm={false}
      />
    </div>
  ),
  interact: async (frame) => {
    frame.querySelector('button')?.click()
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
})

function projectSettings(subpage: 'general' | 'worktrees') {
  return defineFixture({
    width: 520,
    setup: () => {
      Object.assign(window.api, {
        jira: { ...window.api.jira, status: async () => ({ connected: false, viewer: null }) }
      })
    },
    store: { projects: [{ ...project, isStandalone: true }], repos: [host, repo] },
    render: () => (
      <ProjectSettingsSubpageView
        subpage={subpage}
        repo={host}
        project={{ ...project, isStandalone: true }}
        yamlHooks={null}
        selectedHostId="local"
        settings={null}
        repoOwnerSettings={null}
        isLocalWindowsProject={false}
        wslAvailable={false}
        wslDistros={[]}
        wslCapabilitiesLoading={false}
        runtimeSessionSummary={{ liveTerminalCount: 0, activeTaskCount: 0 }}
        projectRuntimeEntries={[]}
        sidebarVisibilityEntry={getRepositoryPresenceSearchEntries(host).sidebarVisibility}
        hooksSection={null}
        updateProject={async () => true}
        updateSelectedRepo={() => {}}
        refreshRepoWorktrees={() => {}}
      />
    )
  })
}

export const general = projectSettings('general')
export const worktrees = projectSettings('worktrees')

const worktree = makeWorktree('billing', 'Billing', {
  workspaceId: 'billing',
  projectId: project.id,
  repoId: repo.id,
  taskFolderMembers: [
    {
      memberId: 'web',
      mode: 'worktree',
      kind: 'git',
      displayName: 'web',
      relativePath: 'web',
      sourcePath: '/projects/web',
      checkoutPath: '/tasks/billing/web',
      branch: 'billing'
    }
  ],
  workspaceFailures: [{ resourceId: 'api', message: 'Branch billing already exists.' }]
})
export const retry = defineFixture({
  store,
  width: 300,
  render: () => (
    <WorkspaceResources
      worktree={worktree}
      repo={repo}
      route={{ worktreeId: worktree.id, hostId: 'local', target: { kind: 'local' } }}
    />
  )
})

export const projectPicker = defineFixture({
  setup: seedPreview,
  width: 560,
  store: {
    repos: [
      repo,
      { ...repo, id: 'api', displayName: 'payments-api', path: '/projects/payments-api' },
      {
        ...repo,
        kind: 'folder',
        id: 'design',
        displayName: 'design docs',
        path: '/projects/design'
      }
    ]
  },
  render: () => <CreateWorkspaceProjectDialog hostId="local" onClose={() => {}} />,
  interact: async (frame) => {
    const dialog = frame.ownerDocument.querySelector('[role="dialog"]')
    dialog?.querySelectorAll<HTMLElement>('[role="checkbox"]').forEach((box) => box.click())
    dialog?.querySelectorAll('input').forEach((input, index) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        index === 0 ? 'Shop' : 'mall'
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
})
