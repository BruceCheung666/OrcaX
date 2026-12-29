import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { resolvePnpmCliInvocation } from '../../tool-invocation/pnpm-cli-invocation.mjs'
import { DESKTOP_STABLE_TAG } from '../versioning/release-tag-patterns.mjs'

const fetchArgs = [
  'fetch',
  '--no-tags',
  '--no-recurse-submodules',
  '--no-write-fetch-head',
  '--no-prune',
  '--refmap='
]
const options = {
  encoding: 'utf8',
  stdio: ['inherit', 'pipe', 'inherit'],
  maxBuffer: 16 * 1024 * 1024
}

export function requireState(ok, message) {
  if (!ok) {
    throw new Error(message)
  }
}

export function git(...args) {
  return execFileSync('git', args, options).trimEnd()
}

export function run(...args) {
  execFileSync('git', ['--no-pager', ...args], { stdio: 'inherit' })
}

export function ref(name) {
  const result = spawnSync('git', ['rev-parse', '--verify', '--quiet', name], options)
  if (result.status === 1) {
    return null
  }
  if (result.error) {
    throw result.error
  }
  requireState(result.status === 0, `无法读取 ${name}`)
  return result.stdout.trim()
}

export function branch(name) {
  return ref(`refs/heads/${name}`)
}

export function requireClean() {
  requireState(
    !git('status', '--porcelain', '--untracked-files=normal'),
    '工作区有未提交的改动，请先用 git status 检查并处理。'
  )
}

export function checkRemote(name, expected, push = false) {
  const url = git('remote', 'get-url', ...(push ? ['--push'] : []), '--all', name)
  const github = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)/i
  const path = url
    .replaceAll('\\', '/')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '')
    .toLowerCase()
  const matches = isAbsolute(url)
    ? path.endsWith(`/${expected.toLowerCase()}`)
    : github.test(url) && path.replace(github, '') === expected.toLowerCase()
  requireState(
    !url.includes('\n') && matches,
    `请核对 ${name}${push ? ' 的推送地址' : ''}，预期仓库为 ${expected}。`
  )
}

export function verifyProduct(base, revision) {
  const before = JSON.parse(git('show', `${base}:package.json`))
  const after = JSON.parse(git('show', `${revision}:package.json`))
  requireState(
    after.name === 'orcax' && after.scripts?.['sync:orca'],
    '缺少 OrcaX 产品标识或同步命令。'
  )
  for (const key of ['name', 'version', 'desktopName', 'homepage']) {
    requireState(before[key] === after[key], `请保留 OrcaX 的 package.json 中的 ${key} 。`)
  }
  requireState(
    before.scripts?.['sync:orca'] === after.scripts?.['sync:orca'],
    '请保留 package.json 中的 sync:orca 命令。'
  )
  for (const command of ['orcax', 'orcax-dev']) {
    requireState(
      after.bin?.[command] && before.bin?.[command] === after.bin[command],
      `请保留 OrcaX 的 ${command} 入口。`
    )
  }
  for (const file of ['sync-orca.mjs', 'sync-orca-git.mjs', 'sync-push-sources.mjs']) {
    const path = `config/scripts/release/fork/${file}`
    requireState(
      !ref(`${base}:${path}`) || ref(`${revision}:${path}`),
      `检查丢失的同步工具 ${path}。`
    )
  }
  const target = 'src/shared/updater/release-target.json'
  const { owner, repo } = JSON.parse(git('show', `${base}:${target}`))
  requireState(
    owner === 'BruceCheung666' && repo === 'OrcaX',
    '当前更新目标并非 BruceCheung666/OrcaX。'
  )
  const source = ref(`${base}:${target}`)
  requireState(source && source === ref(`${revision}:${target}`), '请保留 OrcaX 的更新目标。')
}

export function checkChanged() {
  const pnpm = resolvePnpmCliInvocation()
  const env = { ...process.env, ORCA_BACKGROUND_LAUNCH: '1' }
  // Older macOS pnpm shims fail to exec the pinned release's shebang-less launcher.
  if (process.platform === 'darwin' && pnpm.command === 'pnpm') {
    const { packageManager } = JSON.parse(git('show', 'HEAD:package.json'))
    const version = /^pnpm@(\d+\.\d+\.\d+)(?:\+|$)/.exec(packageManager)?.[1]
    if (version) {
      const home = env.PNPM_HOME || join(homedir(), 'Library', 'pnpm')
      const dir = join(
        home,
        '.tools',
        'pnpm',
        version,
        'node_modules',
        '@pnpm',
        `exe.darwin-${process.arch}`
      )
      if (existsSync(join(dir, 'pnpm'))) {
        env.PATH = `${dir}${delimiter}${env.PATH}`
      }
    }
  }
  execFileSync(pnpm.command, [...pnpm.prefixArgs, 'check:changed'], {
    env,
    shell: pnpm.shell,
    stdio: 'inherit'
  })
}

export function fetchSources(target) {
  if (!git('remote').split(/\r?\n/).includes('upstream')) {
    run(
      'remote',
      'add',
      '--no-tags',
      '-t',
      'main',
      'upstream',
      'https://github.com/stablyai/orca.git'
    )
  }
  checkRemote('upstream', 'stablyai/orca')
  run(...fetchArgs, 'upstream', 'refs/heads/main:refs/remotes/upstream/main')
  const upstream = ref('refs/remotes/upstream/main')
  requireState(
    upstream && JSON.parse(git('show', `${upstream}:package.json`)).name === 'orca',
    '上游 main 不是 Orca。'
  )
  if (target === 'main') {
    return { upstream }
  }
  requireState(DESKTOP_STABLE_TAG.test(target), '只接受官方桌面稳定版。')
  const source = `refs/tags/${target}`
  const local = `refs/upstream/orca/${target}`
  const [published] = git('ls-remote', '--refs', 'upstream', source).split('\t')
  requireState(published, `上游没有发布 ${target}。`)
  if (!ref(local)) {
    run(...fetchArgs, 'upstream', `${source}:${local}`)
  }
  requireState(ref(local) === published, `${target} 的标签已移动，请与用户确认。`)
  const release = ref(`${local}^{commit}`)
  requireState(release, `无法解析 ${target} 的提交。`)
  const pkg = JSON.parse(git('show', `${release}:package.json`))
  requireState(pkg.name === 'orca' && `v${pkg.version}` === target, '上游包名或版本与标签不符。')
  return { upstream, release, published }
}

export function replay(operation, ...args) {
  try {
    run('-c', 'rerere.enabled=false', '-c', 'rebase.updateRefs=false', operation, ...args)
  } catch (error) {
    console.error(
      `请先核对上游删除、替换与冲突。确认取舍后逐项暂存，运行 git -c rerere.enabled=false ${operation} --continue。`
    )
    console.error(
      `放弃时运行 git ${operation} --abort，再切回 main。详见 git show main:.github/FORK_RELEASE.md。`
    )
    throw error
  }
}

export function commits(base, tip) {
  requireState(git('merge-base', '--all', base, tip) === base, `${base} 不是 ${tip} 的唯一基线。`)
  const lines = git('rev-list', '--reverse', '--parents', `${base}..${tip}`).split('\n')
  let previous = base
  return lines.map((line) => {
    const [id, parent, ...extra] = line.split(' ')
    requireState(
      parent === previous && !extra.length,
      '仅支持非空的线性 OrcaX 提交序列，请先审查合并或缺失的提交。'
    )
    previous = id
    return id
  })
}

export function advance(plan, stable, stableTip) {
  const refs = [`update refs/heads/main ${plan.development} ${plan.before}`]
  if (stable) {
    refs.push(`create refs/heads/${stable} ${stableTip}`)
  }
  const worktrees = git('worktree', 'list', '--porcelain').split('\n')
  for (const name of ['main', stable].filter(Boolean)) {
    requireState(!worktrees.includes(`branch refs/heads/${name}`), `${name} 已在其他工作树签出。`)
  }
  execFileSync('git', ['update-ref', '-m', `OrcaX sync ${plan.target}`, '--stdin'], {
    input: `${refs.join('\n')}\n`,
    stdio: ['pipe', 'inherit', 'inherit']
  })
}

export function publish(plan, stable) {
  checkRemote('origin', 'BruceCheung666/OrcaX')
  checkRemote('origin', 'BruceCheung666/OrcaX', true)
  if (stable) {
    checkRemote('upstream', 'stablyai/orca')
    const tag = `refs/tags/${plan.target}`
    requireState(
      git('ls-remote', '--refs', 'upstream', tag) === `${plan.published}\t${tag}`,
      '上游标签已移动或删除，停止推送。'
    )
  }
  const { leaseBase, origin, development, stableTip } = plan
  requireState(
    origin && git('merge-base', '--all', origin, leaseBase) === origin,
    '原 main 未包含同步前的 origin/main，不能覆盖远端历史。'
  )
  requireState(
    branch('main') === development && (!stable || branch(stable) === stableTip),
    '本地分支已发生变化，请重新审查。'
  )
  const main = 'refs/heads/main'
  const release = stable && `refs/heads/${stable}`
  const tips = git('ls-remote', '--refs', 'origin', main, ...(release ? [release] : []))
  requireState(tips === `${origin}\t${main}`, '远端 main 已变化或版本分支已存在，停止发布。')
  const args = ['push', '--atomic', '--no-follow-tags', `--force-with-lease=${main}:${origin}`]
  if (release) {
    args.push(`--force-with-lease=${release}:`)
  }
  args.push('origin', `${development}:${main}`)
  if (release) {
    args.push(`${stableTip}:${release}`)
  }
  checkChanged()
  run(...args)
}
