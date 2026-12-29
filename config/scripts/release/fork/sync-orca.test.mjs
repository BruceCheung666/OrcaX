import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

const tag = 'v1.4.326'
const stable = `release/orca-${tag}`

function setup({ conflict, restored } = {}) {
  const cache = join(homedir(), '.cache')
  mkdirSync(cache, { recursive: true })
  const root = mkdtempSync(join(cache, 'orcax sync '))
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
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
    GIT_EDITOR: 'true',
    npm_execpath: join(root, 'local-check.mjs')
  }
  for (const key of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_COMMON_DIR']) {
    delete env[key]
  }
  const options = { cwd: local, env, encoding: 'utf8', stdio: 'pipe' }
  mkdirSync(local)
  const git = (...args) => execFileSync('git', args, options).trim()
  const sync = (...args) =>
    spawnSync(process.execPath, [join(import.meta.dirname, 'sync-orca.mjs'), ...args], options)
  function write(file, body) {
    writeFileSync(join(local, file), `${body}\n`)
  }
  function commit(message) {
    git('add', '-A')
    git('commit', '-qm', message)
    return git('rev-parse', 'HEAD')
  }
  git('init', '-q', '-b', 'main')
  git('init', '-q', '--bare', origin)
  git('init', '-q', '--bare', upstream)
  git('remote', 'add', 'origin', origin)
  git('remote', 'add', '--no-tags', 'upstream', upstream)
  git('config', 'rebase.updateRefs', 'true')
  write('package.json', JSON.stringify({ name: 'orca', version: '1.4.326' }))
  write('repo-picker', 'one repository')
  write('obsolete', 'remove on main')
  const base = commit('common')
  git('branch', 'vendor/orca')
  git('switch', '-qc', 'official-release')
  write('release-only', 'specific fix')
  if (conflict === 'release') {
    write('repo-picker', 'stable change')
  }
  if (conflict === 'main') {
    write('repo-picker', 'upstream change')
  }
  if (restored) {
    git('rm', 'repo-picker')
  }
  const release = commit('release branch')
  git('tag', '-a', tag, '-m', tag)
  git('push', 'upstream', `refs/tags/${tag}`)
  git('tag', '-d', tag)
  git('switch', '-qc', 'official-main', base)
  git('rm', 'obsolete')
  write('main-only', 'not yet released')
  if (conflict === 'main') {
    write('repo-picker', 'upstream change')
  }
  const development = commit('upstream head')
  git('push', 'upstream', 'HEAD:refs/heads/main')
  git('switch', '-q', 'main')
  write(
    'package.json',
    JSON.stringify({
      name: 'orcax',
      version: '1.0.0',
      bin: { orcax: 'cli', 'orcax-dev': 'dev' },
      scripts: { 'sync:orca': 'node sync' }
    })
  )
  mkdirSync(join(local, 'src/shared/updater'), { recursive: true })
  write('src/shared/updater/release-target.json', '{"owner":"BruceCheung666","repo":"OrcaX"}')
  const first = commit('identity')
  git('branch', 'feature-tip', first)
  write('extension', 'OrcaX')
  if (conflict) {
    write('repo-picker', 'extension')
  }
  if (restored) {
    write('repo-picker', 'proposed restoration')
  }
  const before = commit('extension')
  git('push', 'origin', 'main', 'vendor/orca')
  return { git, sync, before, first, origin, root, base, release, development, write }
}

it('keeps the two authentic parents and excludes both main-only changes and vendor updates from the stable replay', () => {
  const { sync, git, base, before, first, origin, release, development } = setup()
  const result = sync('1.4.326')
  expect(result.status, result.stderr).toBe(0)
  expect(git('rev-parse', 'main~2', `${stable}~2`, 'vendor/orca', 'feature-tip')).toBe(
    [development, release, base, first].join('\n')
  )
  expect(git('diff', '--name-only', development, 'main')).toBe(
    'extension\npackage.json\nsrc/shared/updater/release-target.json'
  )
  expect(git('diff', '--name-only', release, stable)).toBe(
    'extension\npackage.json\nsrc/shared/updater/release-target.json'
  )
  expect(git('log', '-1', '--format=%B', stable)).toContain(
    `(cherry picked from commit ${git('rev-parse', 'main')})`
  )
  expect(git('tag', '-l')).toBe('')
  expect(git('--git-dir', origin, 'rev-parse', 'main', 'vendor/orca')).toBe(`${before}\n${base}`)
  expect(sync(tag).status).toBe(1)
})

it.each(['main', 'release'])(
  'resumes %s conflicts without exposing a partially replayed branch',
  (conflict) => {
    const { git, sync, write, before, base, release, development } = setup({ conflict })
    expect(sync(tag).status).toBe(1)
    expect(git('rev-parse', 'main', 'vendor/orca')).toBe(`${before}\n${base}`)
    expect(git('branch', '--list', stable)).toBe('')
    expect(git('diff', '--name-only', '--diff-filter=U')).toBe('repo-picker')
    write('repo-picker', 'approved reconciliation')
    git('add', 'repo-picker')
    git(conflict === 'main' ? 'rebase' : 'cherry-pick', '--continue')
    const result = sync(tag)
    expect(result.status, result.stderr).toBe(0)
    expect(git('rev-parse', 'main~2', `${stable}~2`)).toBe(`${development}\n${release}`)
    expect(git('show', `${stable}:repo-picker`)).toBe('approved reconciliation')
  }
)

it('requires confirmation for an upstream deletion restored while resolving a conflict', () => {
  const { sync, git, before } = setup({ restored: true })
  expect(sync(tag).status).toBe(1)
  expect(git('diff', '--name-only', '--diff-filter=U')).toBe('repo-picker')
  git('add', 'repo-picker')
  git('cherry-pick', '--continue')
  const tip = git('rev-parse', 'HEAD')
  expect(sync(tag).status).toBe(1)
  expect(git('rev-parse', 'main')).toBe(before)
  const report = git('rev-parse', '--git-path', `orcax-review-release-${tip}.json`)
  const { restored, unchanged } = JSON.parse(
    readFileSync(join(git('rev-parse', '--show-toplevel'), report), 'utf8')
  )
  expect(restored).toEqual(['repo-picker'])
  expect(unchanged).toContain('repo-picker')
  const approved = sync(tag, `--confirm-restored=${tip}`)
  expect(approved.status, approved.stderr).toBe(0)
  expect(git('rev-parse', stable)).toBe(tip)
})

it('leaves the product refs at their original tips when a rebase is abandoned', () => {
  const { sync, git, before, base } = setup({ conflict: 'main' })
  expect(sync(tag).status).toBe(1)
  git('rebase', '--abort')
  const result = sync(tag, '--abort')
  expect(result.status, result.stderr).toBe(0)
  expect(git('rev-parse', 'main', 'vendor/orca')).toBe([before, base].join('\n'))
  expect(git('branch', '--list', stable)).toBe('')
})

it('does not overwrite a moved official tag or a concurrently updated origin/main', () => {
  const { git, sync, base, before, origin } = setup()
  git('update-ref', `refs/upstream/orca/${tag}`, base)
  expect(sync(tag).status).toBe(1)
  expect(git('rev-parse', 'main')).toBe(before)
  const result = sync('main')
  expect(result.status, result.stderr).toBe(0)
  git('--git-dir', origin, 'update-ref', 'refs/heads/main', base)
  expect(sync('main', '--push').status).toBe(1)
  expect(git('--git-dir', origin, 'rev-parse', 'main')).toBe(base)
})

it('publishes the reviewed pair atomically with the original lease and leaves vendor and tags untouched', () => {
  const { git, sync, root, origin, base } = setup()
  writeFileSync(
    join(root, 'local-check.mjs'),
    "import {appendFileSync} from 'node:fs'; appendFileSync(new URL('./checks',import.meta.url),process.argv.slice(2).join(' '))"
  )
  const first = sync('main')
  expect(first.status, first.stderr).toBe(0)
  const prepared = sync(tag)
  expect(prepared.status, prepared.stderr).toBe(0)
  const result = sync(tag, '--push')
  expect(result.status, result.stderr).toBe(0)
  expect(readFileSync(join(root, 'checks'), 'utf8')).toBe('check:changed')
  expect(git('--git-dir', origin, 'rev-parse', 'main', stable, 'vendor/orca')).toBe(
    `${git('rev-parse', 'main', stable)}\n${base}`
  )
  expect(git('--git-dir', origin, 'tag', '-l')).toBe('')
})
