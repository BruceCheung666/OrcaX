import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { projectWorkspaceGitMember } from '#shared/workspace/workspace-git-member'
import { ProjectUpdate } from '#shared/rpc-contract/projects/project-runtime-params'
import { WorkspaceCreateParams } from '#shared/rpc-contract/workspaces/workspace-params'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { createFolderWorkspace } from '../../../workspaces/creation/folder-workspace-creation'
import {
  closeTestStores,
  createStore,
  makeRepo,
  testState
} from '../../../persistence/persistence-test-harness'
import { workspaceCatalogRows } from '../../../workspaces/catalog/managed-workspace-rows'
import { resolveWorkspaceMemberReviewTarget } from '../source-control/workspace-member-git-target'
import { changeWorkspaceMember } from './change-workspace-member'
import { resolveManagedWorkspacePlan } from './workspace-plan'

async function initRepo(cwd: string, directories: readonly string[] = []): Promise<void> {
  await mkdir(cwd)
  const git = async (...args: string[]) => gitExecFileAsync(args, { cwd })
  await git('init', '--quiet')
  await git('symbolic-ref', 'HEAD', 'refs/heads/main')
  for (const dir of directories) {
    await mkdir(join(cwd, dir))
    await writeFile(join(cwd, dir, 'config'), dir)
    await git('add', '--', dir)
  }
  await git(
    '-c',
    'user.email=test@example.org',
    '-c',
    'user.name=Orca',
    '-c',
    'commit.gpgSign=false',
    '-c',
    `core.hooksPath=${join(cwd, '.git', 'unused-hooks')}`,
    'commit',
    '--allow-empty',
    '-m',
    'base'
  )
}

it('retains the workspace and its exact checkouts after restart without checking out the project source', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-workspace-')))
  testState.dir = join(root, 'profile')
  try {
    const store = createStore()
    store.updateSettings({
      workspaceDir: join(root, 'tasks'),
      nestWorkspaces: true,
      refreshLocalBaseRefOnWorktreeCreate: false
    })
    const repo = makeRepo({
      id: 'source',
      path: join(root, 'source'),
      codeCommit: { profile: 'parent-only', region: 'us-east-1' }
    })
    await mkdir(repo.path)
    store.addRepo(repo)
    const projectId = store
      .getProjectHostSetups()
      .find((setup) => setup.repoId === repo.id)!.projectId
    const members = ['api', 'web'].map((id) => ({
      id,
      kind: 'git' as const,
      displayName: id,
      sourcePath: join(root, id),
      sourceHostId: 'local' as const,
      defaultBaseBranch: 'stable'
    }))
    for (const { sourcePath: cwd } of members) {
      await initRepo(cwd)
      await gitExecFileAsync(['remote', 'add', 'origin', cwd], { cwd })
      await gitExecFileAsync(['update-ref', 'refs/remotes/origin/stable', 'HEAD'], { cwd })
    }
    await gitExecFileAsync(['update-ref', 'refs/remotes/origin/release/en', 'HEAD'], {
      cwd: members[1].sourcePath
    })
    store.updateProject(projectId, {
      members: [{ id: 'source', repoId: 'source', displayName: 'source', kind: 'git' }, ...members]
    })
    const request = {
      name: '订单联调',
      repoId: repo.id,
      setupDecision: 'skip' as const,
      workspacePlan: {
        projectId,
        directory: 'order-integration',
        branch: 'billing/client',
        resources: [
          { resourceId: 'api', branch: 'billing/server' },
          { resourceId: 'web', baseRef: 'release/en' }
        ]
      }
    }
    const plan = resolveManagedWorkspacePlan(store, repo, request)
    const { worktree } = await createFolderWorkspace(request, repo, store, plan)
    await store.flushAsync()
    await closeTestStores()
    const reopened = createStore()
    const meta = reopened.getWorktreeMeta(worktree.id)!
    expect(meta.displayName).toBe('订单联调')
    expect(meta.orcaCreationWorkspaceLayout).toEqual({
      path: join(root, 'tasks'),
      nestWorkspaces: false
    })
    expect(meta.workspaceId).toBeTruthy()
    expect(meta.workspaceId).toBe(worktree.workspaceId)
    const rows = workspaceCatalogRows(reopened, repo, [])
    expect(rows.map((row) => row.path)).toEqual([join(root, 'tasks', 'order-integration')])
    const checkouts = meta.taskFolderMembers!
    expect(checkouts.map((member) => member.memberId)).toEqual(['api', 'web'])
    const views = checkouts.map((member) =>
      projectWorkspaceGitMember({ ...meta, id: worktree.id }, member)
    )
    expect(views.map((view) => view.baseRef)).toEqual([
      'refs/remotes/origin/stable',
      'refs/remotes/origin/release/en'
    ])
    const webReview = () =>
      resolveWorkspaceMemberReviewTarget(reopened, { repoSelector: views[1].id }, async () => ({
        ...worktree,
        git: rows[0],
        parentWorktreeId: null,
        childWorktreeIds: [],
        lineage: null
      }))
    const target = await webReview()
    expect(target.repoPath).toBe(checkouts[1].checkoutPath)
    expect(target.repo.codeCommit).toBeUndefined()
    const listedByGit = [{ ...rows[0], path: checkouts[1].checkoutPath }]
    const webRepo = makeRepo({ id: 'web', path: members[1].sourcePath })
    expect(workspaceCatalogRows(reopened, webRepo, listedByGit)).toEqual([])
    const branches = await Promise.all(
      checkouts.map(async ({ checkoutPath: cwd }) =>
        (await gitExecFileAsync(['symbolic-ref', '--short', 'HEAD'], { cwd })).stdout.trim()
      )
    )
    expect(branches).toEqual(['billing/server', 'billing/client'])
    await writeFile(join(checkouts[1].checkoutPath, 'changes.txt'), 'keep')
    const change = { workspaceId: meta.workspaceId!, resourceId: 'web', action: 'detach' as const }
    await expect(changeWorkspaceMember(reopened, repo, worktree.id, change)).rejects.toThrow(/web/)
    await rm(join(checkouts[1].checkoutPath, 'changes.txt'))
    await changeWorkspaceMember(reopened, repo, worktree.id, change)
    await expect(webReview()).rejects.toThrow(/no longer attached/)
    expect(workspaceCatalogRows(reopened, webRepo, listedByGit)).toEqual(listedByGit)
    expect(
      reopened.getWorktreeMeta(worktree.id)?.taskFolderMembers?.map((entry) => entry.memberId)
    ).toEqual(['api'])
    expect(
      (
        await gitExecFileAsync(['branch', '--list', 'billing/client'], {
          cwd: members[1].sourcePath
        })
      ).stdout.trim()
    ).toBe('billing/client')
    await changeWorkspaceMember(reopened, repo, worktree.id, {
      ...change,
      action: 'attach',
      branch: 'billing/client-v2'
    })
    expect(workspaceCatalogRows(reopened, webRepo, listedByGit)).toEqual([])
    await reopened.flushAsync()
    await closeTestStores()
    const restored = createStore().getWorktreeMeta(worktree.id)
    expect(restored?.workspaceId).toBe(worktree.workspaceId)
    expect(restored?.taskFolderMembers?.map((member) => member.branch)).toEqual([
      'billing/server',
      'billing/client-v2'
    ])
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('never removes an existing checkout or a replacement workspace directory on cleanup', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-managed-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({ workspaceDir: join(root, 'tasks'), nestWorkspaces: false })
    const repo = makeRepo({ id: 'app', path: join(root, 'app') })
    await initRepo(repo.path)
    const git = async (...args: string[]) => gitExecFileAsync(args, { cwd: repo.path })
    const docs = join(root, 'docs')
    await mkdir(docs)
    await writeFile(join(docs, 'keep.txt'), 'keep')
    store.addRepo(repo)
    const setup = store.getProjectHostSetups().find((s) => s.repoId === repo.id)!
    store.updateProject(setup.projectId, {
      members: [
        { id: 'app', repoId: repo.id, displayName: 'app', kind: 'git' },
        { id: 'docs', sourcePath: docs, sourceHostId: 'local', displayName: 'docs', kind: 'folder' }
      ]
    })
    const runtime = new OrcaRuntimeService(store)
    const { worktree } = await runtime.parts.workspaceCreation.createManagedWorktree({
      repoSelector: repo.id,
      name: 'balance',
      setupDecision: 'skip',
      workspacePlan: {
        projectId: setup.projectId,
        resources: [{ resourceId: 'app', mode: 'existing' }, { resourceId: 'docs' }]
      }
    })
    const selector = `workspace:${worktree.workspaceId}`
    const row = await runtime.parts.catalog.showManagedWorktree(selector)
    expect(row.workspace?.members.map((m) => m.mode)).toEqual(['existing', 'shared'])
    store.updateProject(setup.projectId, { members: [] })
    await expect(
      runtime.parts.workspaceCreation.projects.createProjectWorkspace({
        projectId: setup.projectId,
        name: 'next',
        resources: [{ resourceId: 'docs' }]
      })
    ).rejects.toThrow(/project resources changed/)
    const { resolveAuthorizedPath } = await import('../../../filesystem/access/filesystem-auth')
    expect(await resolveAuthorizedPath(join(worktree.path, 'docs', 'keep.txt'), store)).toBe(
      join(docs, 'keep.txt')
    )
    await writeFile(join(worktree.path, 'app', 'keep.txt'), 'keep')
    const { readFile, rename } = await import('node:fs/promises')
    await rename(worktree.path, join(root, 'moved'))
    await mkdir(worktree.path)
    await writeFile(
      join(worktree.path, '.orca-task-folder.json'),
      JSON.stringify({ id: 'replacement', members: [] })
    )
    await expect(
      runtime.parts.workspaces.removeManagedWorktree(selector, {
        force: true,
        waitForBackgroundRemoval: true
      })
    ).rejects.toThrow(/replaced/)
    expect(await readFile(join(worktree.path, '.orca-task-folder.json'), 'utf8')).toContain(
      'replacement'
    )
    await rename(worktree.path, join(root, 'replacement'))
    await rename(join(root, 'moved'), worktree.path)
    await runtime.parts.workspaces.removeManagedWorktree(selector, {
      waitForBackgroundRemoval: true
    })
    await expect(readFile(join(worktree.path, '.orca-task-folder.json'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    expect(await readFile(join(repo.path, 'keep.txt'), 'utf8')).toBe('keep')
    expect(await readFile(join(docs, 'keep.txt'), 'utf8')).toBe('keep')
    expect((await git('symbolic-ref', '--short', 'HEAD')).stdout.trim()).toBe('main')
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('keeps shared files and same-ID sparse presets scoped to disk members across reload', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-member-paths-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({
      workspaceDir: join(root, 'tasks'),
      refreshLocalBaseRefOnWorktreeCreate: false
    })
    const project = await new OrcaRuntimeService(
      store
    ).parts.workspaceCreation.projects.createWorkspaceProject('App')
    const members = ['api', 'web'].map((id) => ({
      id,
      displayName: id,
      sourcePath: join(root, id),
      sourceHostId: 'local',
      kind: 'git',
      worktreeSharedPaths: id === 'api' ? ['local/config'] : [],
      sparsePresets: [{ id: 'small', name: 'Small', directories: [id], createdAt: 1, updatedAt: 1 }]
    }))
    for (const { sourcePath: cwd, id } of members) {
      await initRepo(cwd, ['api', 'web'])
      await mkdir(join(cwd, 'local'))
      await writeFile(join(cwd, 'local/config'), id)
    }
    const projectId = project.id
    const { updates } = ProjectUpdate.parse({ projectId, updates: { members } })
    store.updateProject(projectId, updates)
    await store.flushAsync()
    await closeTestStores()
    const runtime = new OrcaRuntimeService(createStore())
    const { workspace } = await runtime.parts.workspaceCreation.projects.createProjectWorkspace(
      WorkspaceCreateParams.parse({
        projectId,
        name: 'integration',
        resources: [
          { resourceId: 'api', sparsePresetId: 'small' },
          { resourceId: 'web', sparsePresetId: 'small' }
        ]
      })
    )
    const [api, web] = workspace.members
    expect(await readFile(join(api.checkoutPath, 'api/config'), 'utf8')).toBe('api')
    expect(await readFile(join(api.checkoutPath, 'local/config'), 'utf8')).toBe('api')
    await expect(readFile(join(api.checkoutPath, 'web/config'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    expect(await readFile(join(web.checkoutPath, 'web/config'), 'utf8')).toBe('web')
    await expect(readFile(join(web.checkoutPath, 'api/config'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    await expect(readFile(join(web.checkoutPath, 'local/config'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('preserves an existing branch when removing a workspace created alongside a remote-only base', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-member-branch-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({
      workspaceDir: join(root, 'tasks'),
      refreshLocalBaseRefOnWorktreeCreate: false
    })
    const runtime = new OrcaRuntimeService(store)
    const { id: projectId } =
      await runtime.parts.workspaceCreation.projects.createWorkspaceProject('Shop')
    const api = join(root, 'api')
    const client = join(root, 'client')
    const upstream = join(root, 'upstream')
    const git = async (cwd: string, ...args: string[]) =>
      (await gitExecFileAsync(args, { cwd })).stdout.trim()
    await initRepo(api, ['src', 'docs'])
    await initRepo(client)
    await initRepo(upstream, ['protocol'])
    await git(api, 'branch', 'team/keep')
    await git(client, 'remote', 'add', 'origin', upstream)
    await git(upstream, 'branch', 'team/release')
    const tip = await git(api, 'rev-parse', 'refs/heads/team/keep')
    store.updateProject(projectId, {
      members: [
        {
          id: 'api',
          displayName: 'api',
          kind: 'git',
          sourcePath: api,
          sourceHostId: 'local',
          sparsePresets: [
            { id: 'src', name: 'Source', directories: ['src'], createdAt: 1, updatedAt: 1 }
          ]
        },
        {
          id: 'client',
          displayName: 'client',
          kind: 'git',
          sourcePath: client,
          sourceHostId: 'local'
        }
      ]
    })
    const { workspace } = await runtime.parts.workspaceCreation.projects.createProjectWorkspace(
      WorkspaceCreateParams.parse({
        projectId,
        name: 'billing',
        resources: [
          {
            resourceId: 'api',
            mode: 'existing-branch',
            branch: 'team/keep',
            sparsePresetId: 'src'
          },
          { resourceId: 'client', branch: 'work', baseRef: 'team/release' }
        ]
      })
    )
    expect(workspace.status).toBe('ready')
    const [server, app] = workspace.members
    expect(await git(server.checkoutPath, 'symbolic-ref', 'HEAD')).toBe('refs/heads/team/keep')
    expect(await git(api, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main')
    expect(await git(client, 'for-each-ref', '--format=%(refname)', 'refs/remotes')).toBe(
      'refs/remotes/origin/team/release'
    )
    expect(await readFile(join(app.checkoutPath, 'protocol/config'), 'utf8')).toBe('protocol')
    expect(app.baseRef).toBe('refs/remotes/origin/team/release')
    await runtime.parts.workspaces.removeManagedWorktree(`workspace:${workspace.id}`, {
      deleteBranch: true,
      waitForBackgroundRemoval: true
    })
    await expect(readFile(join(server.checkoutPath, '.git'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    expect(await git(api, 'rev-parse', 'refs/heads/team/keep')).toBe(tip)
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('retries a remote-only branch as a sparse tracking checkout and preserves it on removal', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-member-remote-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({
      workspaceDir: join(root, 'tasks'),
      refreshLocalBaseRefOnWorktreeCreate: false
    })
    const runtime = new OrcaRuntimeService(store)
    const { id: projectId } =
      await runtime.parts.workspaceCreation.projects.createWorkspaceProject('Shop')
    const repo = join(root, 'client')
    const remote = join(root, 'upstream')
    await initRepo(repo, ['local'])
    await initRepo(remote, ['protocol', 'assets'])
    const git = async (cwd: string, ...args: string[]) =>
      (await gitExecFileAsync(args, { cwd })).stdout.trim()
    await git(repo, 'remote', 'add', 'origin', remote)
    await git(repo, 'tag', 'team/release')
    store.updateProject(projectId, {
      members: [
        {
          id: 'client',
          displayName: 'client',
          kind: 'git',
          sourcePath: repo,
          sourceHostId: 'local',
          defaultBaseBranch: 'main',
          sparsePresets: [
            { id: 'proto', name: 'Protocol', directories: ['protocol'], createdAt: 1, updatedAt: 1 }
          ]
        }
      ]
    })
    const { workspace } = await runtime.parts.workspaceCreation.projects.createProjectWorkspace({
      projectId,
      name: 'billing',
      resources: []
    })
    const change = {
      workspaceId: workspace.id,
      resourceId: 'client',
      action: 'attach' as const,
      mode: 'existing-branch' as const,
      branch: 'team/release',
      sparsePresetId: 'proto'
    }
    await expect(runtime.parts.workspaces.changeWorkspaceMember(change)).rejects.toThrow(
      /not found/
    )
    expect(await git(repo, 'for-each-ref', 'refs/heads/team/release')).toBe('')
    await git(remote, 'branch', 'team/release')
    const {
      members: [member]
    } = await runtime.parts.workspaces.changeWorkspaceMember(change)
    expect(await git(member.checkoutPath, 'symbolic-ref', 'HEAD')).toBe('refs/heads/team/release')
    expect(await git(member.checkoutPath, 'rev-parse', '--symbolic-full-name', '@{upstream}')).toBe(
      'refs/remotes/origin/team/release'
    )
    expect(await git(repo, 'symbolic-ref', 'HEAD')).toBe('refs/heads/main')
    expect(await readFile(join(member.checkoutPath, 'protocol/config'), 'utf8')).toBe('protocol')
    await expect(readFile(join(member.checkoutPath, 'assets/config'))).rejects.toMatchObject({
      code: 'ENOENT'
    })
    await runtime.parts.workspaces.removeManagedWorktree(`workspace:${workspace.id}`, {
      deleteBranch: true,
      waitForBackgroundRemoval: true
    })
    expect(await git(repo, 'rev-parse', 'refs/heads/team/release')).toBe(
      await git(remote, 'rev-parse', 'HEAD')
    )
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('keeps standalone projects and empty workspace identities through catalog projection and SQLite reload', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-standalone-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({ workspaceDir: join(root, 'tasks'), nestWorkspaces: false })
    const runtime = new OrcaRuntimeService(store)
    const project = await runtime.parts.workspaceCreation.projects.createWorkspaceProject('Support')
    const { workspace } = await runtime.parts.workspaceCreation.projects.createProjectWorkspace({
      projectId: project.id,
      name: 'Inbox',
      resources: []
    })
    expect(workspace).toMatchObject({
      projectId: project.id,
      members: [],
      layout: 'managed',
      status: 'ready'
    })
    await store.flushAsync()
    await closeTestStores()
    const restored = createStore()
    const after = new OrcaRuntimeService(restored)
    expect(
      restored
        .getProjects()
        .map(({ id, isStandalone, sourceRepoIds }) => ({ id, isStandalone, sourceRepoIds }))
    ).toEqual([{ id: project.id, isStandalone: true, sourceRepoIds: [] }])
    const { workspaces } = await after.parts.workspaceCreation.projects.listProjectWorkspaces(
      project.id
    )
    expect(workspaces).toEqual([workspace])
    expect(() =>
      restored.parts.projects.deleteStandaloneProject({ projectId: project.id })
    ).toThrow(/managed workspaces/)
    expect(
      (await after.parts.catalog.showManagedWorktree(`workspace:${workspace.id}`)).workspace
    ).toEqual(workspace)
    await after.parts.workspaces.removeManagedWorktree(`workspace:${workspace.id}`, {
      waitForBackgroundRemoval: true
    })
    expect(restored.parts.projects.deleteStandaloneProject({ projectId: project.id })?.id).toBe(
      project.id
    )
    expect(restored.getRepos()).toEqual([])
    expect(restored.getProjects()).toEqual([])
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})

it('retries one failed resource after restart without recreating the successful worktree', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-retry-')))
  testState.dir = join(root, 'profile')
  try {
    const { OrcaRuntimeService } = await import('../../orca-runtime')
    const store = createStore()
    store.updateSettings({
      workspaceDir: join(root, 'tasks'),
      nestWorkspaces: false,
      branchPrefix: 'custom',
      branchPrefixCustom: 'team'
    })
    for (const id of ['api', 'web']) {
      const repo = makeRepo({ id, displayName: id, path: join(root, id) })
      await initRepo(repo.path)
      store.addRepo(repo)
    }
    const runtime = new OrcaRuntimeService(store)
    const project = await runtime.parts.workspaceCreation.projects.createWorkspaceProject('Shop', [
      'api',
      'web'
    ])
    const { workspace } = await runtime.parts.workspaceCreation.projects.createProjectWorkspace({
      projectId: project.id,
      name: 'billing',
      resources: [{ resourceId: 'api' }, { resourceId: 'web', baseRef: 'missing' }]
    })
    expect(workspace).toMatchObject({
      status: 'degraded',
      failures: [{ resourceId: 'web', baseRef: 'missing' }],
      members: [{ memberId: 'api', branch: 'team/billing' }]
    })
    const original = workspace.members[0].checkoutPath
    await writeFile(join(original, 'uncommitted.txt'), 'pending')
    await store.flushAsync()
    await closeTestStores()
    const restored = createStore()
    restored.updateSettings({ branchPrefix: 'none' })
    const after = new OrcaRuntimeService(restored)
    await after.parts.workspaces.setWorkspaceArchived(workspace.id, true)
    await expect(
      after.parts.workspaces.changeWorkspaceMember({
        workspaceId: workspace.id,
        action: 'detach',
        resourceId: 'web'
      })
    ).rejects.toThrow(/unavailable/)
    await after.parts.workspaces.setWorkspaceArchived(workspace.id, false)
    const { members } = await after.parts.workspaces.changeWorkspaceMember({
      workspaceId: workspace.id,
      action: 'retry',
      resourceId: 'web',
      baseRef: null
    })
    expect(members.map((m) => m.branch)).toEqual(['team/billing', 'team/billing'])
    const row = await after.parts.catalog.showManagedWorktree(`path:${original}`)
    expect(row.workspace).toMatchObject({ id: workspace.id, status: 'ready', root: workspace.root })
    const { collectAuthorizedMultiRepoStatus } =
      await import('../source-control/task-folder-workspace-status')
    const status = await collectAuthorizedMultiRepoStatus(restored, {
      worktreeId: row.id,
      workspaceRoot: workspace.root
    })
    expect(status.repositories.map((entry) => entry.memberId).sort()).toEqual(['api', 'web'])
    expect(status.totalChangedFiles).toBe(1)
    const { workspaces } = await after.parts.workspaceCreation.projects.listProjectWorkspaces()
    expect(
      workspaces.filter((entry) => entry.layout === 'managed').map((entry) => entry.id)
    ).toEqual([workspace.id])
    expect(workspaces.some((entry) => entry.root === original)).toBe(false)
  } finally {
    await closeTestStores()
    await rm(root, { recursive: true, force: true })
  }
})
