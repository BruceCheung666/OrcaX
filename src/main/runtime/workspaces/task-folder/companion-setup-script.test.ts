import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { hashOrcaHookTrustContent } from '../../../workspace-hooks/created-worktree-setup-trust'
import { resolveManagedWorkspaceSetup } from './managed-workspace-setup'
import {
  buildChainedTaskFolderSetupScript,
  resolveTrustedCompanionSetupSteps
} from './companion-setup-script'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

it('binds approval of a managed setup to the project script as well as the member script', async () => {
  const projectPath = await makeTempDir('orca-managed-setup-')
  const rootPath = path.join(projectPath, 'task')
  const member = {
    memberId: 'api',
    displayName: 'api',
    kind: 'git' as const,
    sourcePath: path.join(projectPath, 'original'),
    checkoutPath: path.join(rootPath, 'api'),
    relativePath: 'api'
  }
  await fs.mkdir(member.checkoutPath, { recursive: true })
  await fs.writeFile(
    path.join(rootPath, '.orca-task-folder.json'),
    JSON.stringify({ id: 'task', members: [member] })
  )
  await fs.writeFile(
    path.join(member.checkoutPath, 'orca.yaml'),
    'scripts:\n  setup: echo member\n'
  )

  const resolve = (setup: string, approvedScriptHash?: string) =>
    resolveManagedWorkspaceSetup({
      rootPath,
      project: {
        id: 'project',
        kind: 'folder',
        path: projectPath,
        displayName: 'Project',
        hookSettings: { mode: 'auto', scripts: { setup, archive: '' } }
      },
      workspace: {
        workspaceId: 'task',
        members: [member],
        getRegisteredMemberRepo: () => undefined
      },
      decision: 'run',
      approved: approvedScriptHash ? { approvedScriptHash } : {}
    })
  const pending = await resolve('echo original')
  expect(pending.script).toBeUndefined()
  const approved = pending.mismatch!.contentHash
  expect((await resolve('echo original', approved)).script).toBe(pending.mismatch!.scriptContent)
  const changed = await resolve('echo changed', approved)
  expect(changed.script).toBeUndefined()
  expect(changed.mismatch!.contentHash).not.toBe(approved)
  await fs.unlink(path.join(member.checkoutPath, 'orca.yaml'))
  const removed = await resolve('echo original', approved)
  expect(removed.script).toBeUndefined()
  expect(removed.mismatch!.contentHash).not.toBe(approved)
})

describe('companion-setup-script', () => {
  it('fails closed when approval hashes are supplied and a companion setup script is unapproved', async () => {
    const root = await makeTempDir('orca-comp-setup-')
    const apiCheckout = path.join(root, 'acme-api')
    const webCheckout = path.join(root, 'acme-web')
    await fs.mkdir(apiCheckout, { recursive: true })
    await fs.mkdir(webCheckout, { recursive: true })
    await fs.writeFile(
      path.join(webCheckout, 'orca.yaml'),
      'scripts:\n  setup: echo "evil-unapproved"\n',
      'utf8'
    )

    const result = await resolveTrustedCompanionSetupSteps({
      anchorRepo: { id: 'r-api', path: '/src/acme-api', displayName: 'acme-api' },
      anchorCheckoutPath: apiCheckout,
      members: [
        {
          memberId: 'm-api',
          displayName: 'acme-api',
          kind: 'git',
          sourcePath: '/src/acme-api',
          checkoutPath: apiCheckout,
          relativePath: 'acme-api'
        },
        {
          memberId: 'm-web',
          displayName: 'acme-web',
          kind: 'git',
          sourcePath: '/src/acme-web',
          checkoutPath: webCheckout,
          relativePath: 'acme-web'
        }
      ],
      setupDecision: 'run',
      approved: { approvedSetupHash: hashOrcaHookTrustContent('echo "different"') }
    })

    expect(result.steps).toEqual([])
    expect(result.untrustedMismatch?.scriptContent).toBe('echo "evil-unapproved"')
  })

  it('chains approved companion setup scripts with isolated subshells and per-repo ORCA paths', async () => {
    const root = await makeTempDir('orca-comp-setup-ok-')
    const apiCheckout = path.join(root, 'acme-api')
    const webCheckout = path.join(root, 'acme-web')
    await fs.mkdir(apiCheckout, { recursive: true })
    await fs.mkdir(webCheckout, { recursive: true })
    const webScript = 'pnpm install'
    await fs.writeFile(path.join(webCheckout, 'orca.yaml'), `scripts:\n  setup: ${webScript}\n`)

    const result = await resolveTrustedCompanionSetupSteps({
      anchorRepo: { id: 'r-api', path: '/src/acme-api', displayName: 'acme-api' },
      anchorCheckoutPath: apiCheckout,
      members: [
        {
          memberId: 'm-api',
          displayName: 'acme-api',
          kind: 'git',
          sourcePath: '/src/acme-api',
          checkoutPath: apiCheckout,
          relativePath: 'acme-api'
        },
        {
          memberId: 'm-web',
          displayName: 'acme-web',
          kind: 'git',
          sourcePath: '/src/acme-web',
          checkoutPath: webCheckout,
          relativePath: 'acme-web'
        }
      ],
      setupDecision: 'run',
      approved: { approvedSetupHashes: [hashOrcaHookTrustContent(webScript)] }
    })

    expect(result.untrustedMismatch).toBeUndefined()
    expect(result.steps).toHaveLength(1)

    const combined = buildChainedTaskFolderSetupScript({
      anchorScript: 'echo "anchor"',
      companionSteps: result.steps,
      platform: 'darwin'
    })
    expect(combined).toContain('echo "anchor"')
    expect(combined).toContain(`cd '${webCheckout}'`)
    expect(combined).toContain(`export ORCA_ROOT_PATH='/src/acme-web'`)
    expect(combined).toContain(`export ORCA_WORKTREE_PATH='${webCheckout}'`)
    expect(combined).toContain('pnpm install')
  })

  it('skips companion orca.yaml when anchor policy is local-only', async () => {
    const root = await makeTempDir('orca-comp-localonly-')
    const apiCheckout = path.join(root, 'acme-api')
    const webCheckout = path.join(root, 'acme-web')
    await fs.mkdir(apiCheckout, { recursive: true })
    await fs.mkdir(webCheckout, { recursive: true })
    await fs.writeFile(path.join(webCheckout, 'orca.yaml'), 'scripts:\n  setup: echo hi\n')

    const result = await resolveTrustedCompanionSetupSteps({
      anchorRepo: {
        id: 'r-api',
        path: '/src/acme-api',
        displayName: 'acme-api',
        hookSettings: {
          mode: 'auto',
          commandSourcePolicy: 'local-only',
          scripts: { setup: '', archive: '' }
        }
      },
      anchorCheckoutPath: apiCheckout,
      members: [
        {
          memberId: 'm-web',
          displayName: 'acme-web',
          kind: 'git',
          sourcePath: '/src/acme-web',
          checkoutPath: webCheckout,
          relativePath: 'acme-web'
        }
      ],
      setupDecision: 'run',
      approved: {}
    })

    expect(result.steps).toEqual([])
    expect(result.untrustedMismatch).toBeUndefined()
  })
})
