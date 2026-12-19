import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'orcax sync '))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const local = join(root, 'working copy')
  const origin = join(root, 'BruceCheung666', 'OrcaX.git')
  const upstream = join(root, 'stablyai', 'orca.git')
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: join(root, 'no-global-config'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid'
  }
  const options = { cwd: local, env, encoding: 'utf8', stdio: 'pipe' }
  function git(...args) {
    return execFileSync('git', args, options).trim()
  }
  function commit(dir, name, version) {
    writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name, version }, null, 2)}\n`)
    writeFileSync(join(dir, 'feature.txt'), `${version}\n`)
    git('-C', dir, 'add', 'package.json', 'feature.txt')
    git('-C', dir, 'commit', '-qm', version)
    return git('-C', dir, 'rev-parse', 'HEAD')
  }
  function sync(version = '1.4.315') {
    return spawnSync(
      process.execPath,
      [join(import.meta.dirname, 'sync-orca.mjs'), version],
      options
    )
  }
  mkdirSync(local)
  git('init', '-q')
  git('symbolic-ref', 'HEAD', 'refs/heads/main')
  const previous = commit(local, 'orca', '1.4.314')
  git('branch', 'vendor/orca')
  const base = commit(local, 'orcax', '1.0.0')
  git('tag', 'v1.4.315')
  mkdirSync(upstream, { recursive: true })
  git('init', '-q', upstream)
  git('-C', upstream, 'fetch', '--no-tags', local, 'refs/heads/vendor/orca:refs/tags/v1.4.314')
  const release = commit(upstream, 'orca', '1.4.315')
  git('-C', upstream, 'tag', '-a', 'v1.4.315', '-m', 'release')
  git('clone', '--bare', '-q', '.', origin)
  git('remote', 'add', 'origin', origin)
  git('remote', 'add', 'upstream', upstream)

  return { git, sync, commit, local, origin, upstream, previous, base, release }
}

it('keeps both branches intact on conflict and resumes with the exact upstream tree as the second parent', () => {
  const { git, sync, local, origin, previous, base, release } = setup()
  const stopped = sync()
  expect(stopped.status, stopped.stderr).toBe(1)
  expect(git('rev-parse', 'main', 'vendor/orca')).toBe(`${base}\n${previous}`)
  expect(git('diff', '--name-only', '--diff-filter=U')).toBe('feature.txt')
  const snapshot = git('rev-parse', 'MERGE_HEAD')
  writeFileSync(join(local, 'feature.txt'), 'resolved\n')
  git('add', 'feature.txt')
  const resumed = sync()
  expect(resumed.status, resumed.stderr).toBe(0)
  expect(git('show', '-s', '--format=%P', 'main')).toBe(`${base} ${snapshot}`)
  expect(git('rev-parse', 'vendor/orca', 'vendor/orca^')).toBe(`${snapshot}\n${previous}`)
  expect(git('rev-parse', 'vendor/orca^{tree}')).toBe(git('rev-parse', `${release}^{tree}`))
  expect(JSON.parse(git('show', 'main:package.json'))).toEqual({
    name: 'orcax',
    version: '1.0.0'
  })
  expect(git('rev-parse', 'refs/tags/v1.4.315')).toBe(base)
  expect(git('-C', origin, 'rev-parse', 'main', 'vendor/orca')).toBe(`${base}\n${previous}`)
})

it('rejects a vendor tree containing a local file even when main includes that snapshot', () => {
  const { git, sync, local, origin, previous } = setup()
  git('switch', 'vendor/orca')
  writeFileSync(join(local, 'custom.txt'), 'OrcaX only\n')
  git('add', 'custom.txt')
  git('commit', '-qm', 'vendor(orca): v1.4.314', '-m', `Upstream-Commit: ${previous}`)
  git('switch', 'main')
  git('merge', '--no-edit', 'vendor/orca')
  git('-C', origin, 'fetch', '--no-tags', local, 'main:main', 'vendor/orca:vendor/orca')

  const before = git('rev-parse', 'main', 'vendor/orca')
  const result = sync()
  expect(result.status, result.stderr).toBe(1)
  expect(git('rev-parse', 'main', 'vendor/orca')).toBe(before)
  expect(git('branch', '--show-current')).toBe('main')
  expect(git('branch', '--list', 'import/*', 'sync/*')).toBe('')
})

it('stops before fast-forwarding when origin advanced only main at the previous upgrade', () => {
  const { git, sync, commit, origin, upstream, previous, base, release } = setup()
  commit(upstream, 'orca', '1.4.316')
  git('-C', upstream, 'tag', 'v1.4.316')
  const remote = (...args) => git('-C', origin, ...args)
  remote('fetch', '--no-tags', upstream, 'refs/tags/v1.4.315')
  const snapshot = remote(
    'commit-tree',
    `${release}^{tree}`,
    '-p',
    previous,
    '-m',
    'vendor(orca): v1.4.315',
    '-m',
    `Upstream-Commit: ${release}`
  )
  const merged = remote('commit-tree', `${base}^{tree}`, '-p', base, '-p', snapshot, '-m', 'sync')
  remote('update-ref', 'refs/heads/main', merged, base)

  const result = sync('1.4.316')
  expect(result.status, result.stderr).toBe(1)
  expect(git('rev-parse', 'main', 'vendor/orca')).toBe(`${base}\n${previous}`)
  expect(git('branch', '--list', 'import/*', 'sync/*')).toBe('')
})
