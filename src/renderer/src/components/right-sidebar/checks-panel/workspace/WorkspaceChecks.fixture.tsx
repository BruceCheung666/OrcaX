import { defineFixture } from '@/component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import type { HostedReviewForBranchArgs } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import type { Worktree } from '../../../../../../shared/worktree/types'
import ChecksPanel from '../ChecksPanel'

const root = '/workspace/preview'
const members = ['client', 'services', 'tools'].map((name) => ({
  memberId: name,
  displayName: name,
  kind: 'git' as const,
  relativePath: name,
  sourcePath: `/src/${name}`,
  checkoutPath: `${root}/${name}`
}))
const workspace: Worktree = {
  id: 'demo::/workspace/preview',
  repoId: 'demo',
  hostId: 'local',
  workspaceId: 'preview',
  displayName: 'Release preview',
  path: root,
  branch: '',
  head: '',
  taskFolderRoot: root,
  taskFolderMembers: members,
  isBare: false,
  isMainWorktree: false,
  isArchived: false,
  isUnread: false,
  isPinned: false,
  comment: '',
  linkedIssue: null,
  linkedPR: null,
  linkedLinearIssue: null,
  lastActivityAt: 0,
  sortOrder: 0
}

function setup() {
  const { projects, hostedReview } = window.api
  Reflect.set(window.api, 'projects', {
    ...projects,
    getMultiRepoStatus: async () => ({
      workspaceRoot: root,
      scannedAt: 1,
      totalChangedFiles: 0,
      memberGit: true,
      repositories: members.map((member, index) => ({
        rootPath: member.checkoutPath,
        memberId: member.memberId,
        branch: ['feature/team-invitations', 'release/feature-long-branch-20261217', 'main'][index],
        head: 'a'.repeat(40)
      }))
    })
  })
  Reflect.set(window.api, 'hostedReview', {
    ...hostedReview,
    forBranch: async ({
      taskFolderMemberId,
      includeTaskFolderChecks
    }: HostedReviewForBranchArgs) => {
      const gitlab = taskFolderMemberId === 'services'
      return {
        readOutcome: 'provider',
        review:
          taskFolderMemberId === 'tools'
            ? null
            : {
                provider: gitlab ? 'gitlab' : 'github',
                status: gitlab ? 'failure' : 'success',
                state: 'open',
                number: gitlab ? 89 : 42,
                title: gitlab ? 'Validate event processing before release' : 'Add team invitations',
                baseRefName: 'main',
                url: 'https://example.org/reviews/preview'
              },
        taskFolderChecks: includeTaskFolderChecks
          ? {
              pipeline: gitlab
                ? {
                    id: 202,
                    status: 'failed',
                    checkStatus: 'failure',
                    webUrl: 'https://example.org/ci/202'
                  }
                : undefined,
              checks: ['lint', 'integration', 'build'].map((name, index) => ({
                name,
                status: 'completed',
                conclusion: gitlab && index === 1 ? 'failure' : 'success',
                url: `https://example.org/jobs/${name}`
              }))
            }
          : undefined
      }
    }
  })
  const previous = i18n.language
  return () => {
    Reflect.set(window.api, 'projects', projects)
    Reflect.set(window.api, 'hostedReview', hostedReview)
    void i18n.changeLanguage(previous)
  }
}

function checks(width: number, view: 'overview' | 'member' | 'switcher' = 'overview') {
  return defineFixture({
    width: width + 32,
    setup,
    store: {
      rightSidebarOpen: true,
      rightSidebarTab: 'checks',
      activeWorktreeId: workspace.id,
      activeRepoId: workspace.repoId,
      repos: [
        {
          id: 'demo',
          kind: 'folder',
          path: '/src',
          displayName: 'Project',
          badgeColor: '',
          addedAt: 0
        }
      ],
      worktreesByRepo: { demo: [workspace] },
      getKnownWorktreeById: (id) => (id === workspace.id ? workspace : undefined)
    },
    render: () => (
      <div className="flex h-96 flex-col border border-border bg-background" style={{ width }}>
        <ChecksPanel />
      </div>
    ),
    interact: async (frame) => {
      await i18n.changeLanguage(await loadRendererUiLanguage('zh'))
      if (view !== 'overview') {
        for (const button of frame.querySelectorAll('button')) {
          if (button.textContent?.includes('services')) {
            button.click()
            break
          }
        }
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      if (view === 'switcher') {
        frame
          .querySelector('[data-slot="dropdown-menu-trigger"]')
          ?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      }
    }
  })
}
export const overview = checks(280)
export const member = checks(280, 'member')
export const switcher = checks(280, 'switcher')
export const narrow = checks(205)
