import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { resolvePnpmCliInvocation } from '../../tool-invocation/pnpm-cli-invocation.mjs'
import { DESKTOP_STABLE_TAG } from '../versioning/release-tag-patterns.mjs'
import { compareReleaseTags } from '../versioning/stable-release-tags.mjs'
import { repository } from './fork-version.mjs'

const command = process.env.npm_config_user_agent?.startsWith('npm/')
  ? 'npm run sync:orca --'
  : 'pnpm sync:orca'
const usage = `${command} <[v]X.Y.Z> [--push]`
const vendor = 'vendor/orca'
const fetchArgs = ['fetch', '--no-tags', '--no-recurse-submodules']
const options = {
  encoding: 'utf8',
  stdio: ['inherit', 'pipe', 'inherit'],
  maxBuffer: 16 * 1024 * 1024
}

function requireState(ok, message) {
  if (!ok) {
    throw new Error(message)
  }
}

function git(...args) {
  return execFileSync('git', args, options).trimEnd()
}

function run(...args) {
  execFileSync('git', ['--no-pager', ...args], { stdio: 'inherit' })
}

function ref(name) {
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

function branch(name) {
  return ref(`refs/heads/${name}`)
}

function requireClean() {
  requireState(
    !git('status', '--porcelain', '--untracked-files=normal'),
    '工作区有未提交的改动，请先用 git status 检查并处理。'
  )
}

function checkRemote(name, expected, push = false) {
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

function fetchRelease(tag) {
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
  const source = `refs/tags/${tag}`
  const target = `refs/upstream/orca/${tag}`
  const [published] = git('ls-remote', '--refs', 'upstream', source).split('\t')
  requireState(published, `上游没有发布 ${tag}。`)
  if (!ref(target)) {
    run(...fetchArgs, 'upstream', `${source}:${target}`)
  }
  requireState(ref(target) === published, `上游 ${tag} 的标签已移动，请人工核对。`)
  const sha = git('rev-parse', '--verify', `${target}^{commit}`)
  const pkg = JSON.parse(git('show', `${sha}:package.json`))
  requireState(pkg.name === 'orca' && `v${pkg.version}` === tag, '上游包名或版本与标签不符。')
  console.log(`Orca ${tag}  ${sha}`)
  return sha
}

function requireAvailable(...names) {
  const worktrees = git('worktree', 'list', '--porcelain').split(/\r?\n/)
  for (const name of names) {
    requireState(!worktrees.includes(`branch refs/heads/${name}`), `请先在其他工作区切出 ${name}。`)
  }
}

function verifyBranchPair(main, snapshot, location) {
  requireState(
    git('merge-base', main, snapshot) === snapshot,
    `${location} 的 vendor/orca 尚未合入 main。请先按 AGENTS.md 核对并修复基线。`
  )
  // A main-only push leaves the older vendor tip reachable from main.
  const missing = git(
    'log',
    '-1',
    '--no-merges',
    '--format=%H',
    '--basic-regexp',
    '--all-match',
    '--grep=^vendor(orca): v',
    '--grep=^Upstream-Commit: ',
    `${snapshot}..${main}`
  )
  requireState(
    !missing,
    `${location} 的 main 已合入 vendor/orca 缺少的快照 ${missing}。请先按 AGENTS.md 核对并修复基线。`
  )
}

function prepareBranches(current, remoteMain, remoteVendor) {
  requireAvailable(vendor)
  if (!branch(vendor)) {
    run('branch', '--track', vendor, 'origin/vendor/orca')
  }
  if (
    current === 'main' &&
    git('merge-base', 'main', remoteMain) === branch('main') &&
    git('merge-base', vendor, remoteVendor) === branch(vendor)
  ) {
    if (branch('main') !== remoteMain) {
      run('merge', '--ff-only', '--no-stat', remoteMain)
    }
    if (branch(vendor) !== remoteVendor) {
      run(...fetchArgs, '.', `refs/remotes/origin/vendor/orca:refs/heads/${vendor}`)
    }
  }
}

function snapshotMessage(tag, sha) {
  return `vendor(orca): ${tag}\n\nUpstream-Commit: ${sha}`
}

function verifySnapshot(id, tag, sha, name, previous) {
  const [tree, parents, ...message] = git('show', '-s', '--format=%T%n%P%n%B', id).split('\n')
  requireState(
    tree === ref(`${sha}^{tree}`),
    `${name} 的文件树与上游 ${tag} 不一致，请先核对基线。`
  )
  // The initial baseline may be the official release commit itself.
  if (!previous && id === sha) {
    return
  }
  const singleParent = parents.length > 0 && !parents.includes(' ')
  requireState(
    (previous ? parents === previous : singleParent) &&
      message.join('\n') === snapshotMessage(tag, sha),
    `${name} 的父提交或上游来源与 ${tag} 不符，请先核对基线。`
  )
}

function verifyOriginBaseline(remoteMain, remoteVendor, tag, sha) {
  verifyBranchPair(remoteMain, remoteVendor, 'origin')
  const oldTag = `v${JSON.parse(git('show', `${remoteVendor}:package.json`)).version}`
  requireState(DESKTOP_STABLE_TAG.test(oldTag), 'origin/vendor/orca 的版本号无效。')
  requireState(compareReleaseTags(tag, oldTag) >= 0, `当前基线为 ${oldTag}，请指定更新的稳定版本。`)
  const oldSha = oldTag === tag ? sha : fetchRelease(oldTag)
  verifySnapshot(remoteVendor, oldTag, oldSha, 'origin/vendor/orca')
  return oldTag
}

function prepareSnapshot(tag, sha, previous, name) {
  if (!branch(name)) {
    const tree = git('rev-parse', `${sha}^{tree}`)
    const id = git('commit-tree', tree, '-p', previous, '-m', snapshotMessage(tag, sha))
    run('branch', '--no-track', name, id)
  }
  const id = branch(name)
  verifySnapshot(id, tag, sha, name, previous)
  return id
}

// Retry only the manifest's three-way merge with the upstream version bump removed.
function mergePackageVersion() {
  if (!git('diff', '--name-only', '--diff-filter=U', '--', 'package.json')) {
    return
  }
  const base = JSON.parse(git('show', ':1:package.json'))
  const ours = JSON.parse(git('show', ':2:package.json'))
  const theirs = JSON.parse(git('show', ':3:package.json'))
  theirs.version = base.version
  const dir = mkdtempSync(join(tmpdir(), 'orcax-sync-'))
  try {
    const paths = [ours, base, theirs].map((pkg, index) => {
      const path = join(dir, `${index}.json`)
      writeFileSync(path, `${JSON.stringify(pkg, null, 2)}\n`)
      return path
    })
    const result = spawnSync('git', ['merge-file', '-p', ...paths], options)
    if (result.status !== 0 || JSON.parse(result.stdout).version !== ours.version) {
      return
    }
    writeFileSync('package.json', result.stdout)
    run('add', '--', 'package.json')
    console.log(`已合并 package.json，保留 OrcaX 版本 ${ours.version}。`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function verifyProduct(base, revision) {
  const before = JSON.parse(git('show', `${base}:package.json`))
  const after = JSON.parse(git('show', `${revision}:package.json`))
  for (const key of ['name', 'version', 'desktopName', 'homepage']) {
    requireState(
      before[key] === after[key],
      `请保留 OrcaX 的 package.json 中的 ${key} 并重新暂存。`
    )
  }
  requireState(
    before.scripts?.['sync:orca'] === after.scripts?.['sync:orca'],
    '请保留 package.json 中的 sync:orca 命令。'
  )
  const target = 'src/shared/updater/release-target.json'
  requireState(
    ref(`${base}:${target}`) === ref(`${revision}:${target}`),
    '请保留 OrcaX 的更新目标。'
  )
}

function mergeRelease({ tag, base, previous, snapshot, sync, imported, retry }) {
  const existing = branch(sync)
  if (!existing) {
    requireClean()
    run('switch', '--no-track', '-c', sync, base)
  } else if (existing === base && git('branch', '--show-current') === 'main') {
    requireClean()
    run('switch', sync)
  }
  requireState(
    git('branch', '--show-current') === sync,
    `请检查已有的 ${sync}，切换到该分支后再继续。`
  )
  if (branch(sync) === base) {
    if (!ref('MERGE_HEAD')) {
      requireClean()
      const result = spawnSync(
        'git',
        ['merge', '--no-ff', '--no-commit', '--no-overwrite-ignore', snapshot],
        options
      )
      if (result.error) {
        throw result.error
      }
      requireState(
        [0, 1].includes(result.status) && ref('MERGE_HEAD') === snapshot,
        `合并未能启动，请检查 git status。\n${result.stdout}`
      )
      mergePackageVersion()
    }
    requireState(ref('MERGE_HEAD') === snapshot, '正在进行其他合并，已停止。')
    const conflicts = git('diff', '--name-only', '--diff-filter=U')
    requireState(
      !conflicts,
      `请解决以下冲突，使用 git add 或 git rm 标记解决，再运行 ${retry}。\n${conflicts}\n要取消合并，可运行 git merge --abort。`
    )
    requireState(
      !git('diff', '--name-only') && !git('ls-files', '--others', '--exclude-standard'),
      `请先检查并暂存已解决的文件，再运行 ${retry}。`
    )
    run('diff', '--cached', '--check')
    verifyProduct(base, '')
    run('commit', '-m', `chore(sync): merge Orca ${tag}`)
  }
  requireClean()
  const merged = branch(sync)
  requireState(
    git('show', '-s', '--format=%P', merged) === `${base} ${snapshot}`,
    `${sync} 的合并父提交与预期不符。`
  )
  verifyProduct(base, merged)
  console.log('本次合入的变更')
  run('diff', '--stat=100,65,15', base, merged)
  console.log('OrcaX 相对新版 Orca 保留的差异')
  run('diff', '--stat=100,65,10', snapshot, merged)
  requireAvailable('main', vendor)
  // Both parents have been verified. Advance the two inactive branches together or leave both alone.
  const updates = [
    `verify refs/heads/${sync} ${merged}`,
    `verify refs/heads/${imported} ${snapshot}`,
    `update refs/heads/main ${merged} ${base}`,
    `update refs/heads/${vendor} ${snapshot} ${previous}`
  ]
  execFileSync('git', ['update-ref', '-m', `sync Orca ${tag}`, '--stdin'], {
    input: `${updates.join('\n')}\n`,
    stdio: ['pipe', 'inherit', 'inherit']
  })
  run('switch', 'main')
  requireState(
    branch(vendor) === snapshot && branch('main') === merged,
    '本地分支发生变化，请人工检查。'
  )
  run('branch', '-d', sync, imported)
}

function checkChanged() {
  const pnpm = resolvePnpmCliInvocation()
  const env = { ...process.env }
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

function publish(main, snapshot, remoteMain, remoteVendor) {
  requireState(
    git('show', '-s', '--format=%P', main) === `${remoteMain} ${snapshot}` &&
      git('show', '-s', '--format=%P', snapshot) === remoteVendor,
    '本地合并与 origin 的起点不一致，请检查两个分支的历史。'
  )
  verifyProduct(remoteMain, main)
  checkChanged()
  requireClean()
  checkRemote('origin', repository, true)
  requireState(
    branch('main') === main &&
      branch(vendor) === snapshot &&
      git('branch', '--show-current') === 'main',
    '检查期间分支已移动，已停止推送。'
  )
  run(
    'push',
    '--atomic',
    '--no-follow-tags',
    '--recurse-submodules=no',
    'origin',
    `${main}:refs/heads/main`,
    `${snapshot}:refs/heads/${vendor}`
  )
  const heads = git(
    'ls-remote',
    '--heads',
    'origin',
    'refs/heads/main',
    `refs/heads/${vendor}`
  ).split(/\r?\n/)
  requireState(
    heads.includes(`${main}\trefs/heads/main`) &&
      heads.includes(`${snapshot}\trefs/heads/${vendor}`),
    '远端分支与本地提交不符，请核对 origin。'
  )
  console.log('已推送并核对 origin/main 和 origin/vendor/orca。')
}

function syncOrca(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log(
      `${usage}\n默认只在本地同步。加 --push 后运行 pnpm check:changed 并原子推送两个分支。`
    )
    return
  }
  const push = args.includes('--push')
  const version = args.find((arg) => arg !== '--push')
  const tag = version?.startsWith('v') ? version : `v${version}`
  requireState(args.length === (push ? 2 : 1) && DESKTOP_STABLE_TAG.test(tag), usage)
  const sync = `sync/orca-${tag}`
  const imported = `import/orca-${tag}`
  const retry = `${command} ${tag}${push ? ' --push' : ''}`
  requireState(!git('rev-parse', '--show-prefix'), '请在 OrcaX 仓库根目录运行。')
  const current = git('branch', '--show-current')
  requireState(current === 'main' || current === sync, `请从 main 开始，或回到 ${sync} 继续。`)
  const gitDir = git('rev-parse', '--git-dir')
  for (const operation of [
    'rebase-apply',
    'rebase-merge',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'sequencer'
  ]) {
    requireState(!existsSync(join(gitDir, operation)), '请先完成当前 Git 操作。')
  }
  if (ref('MERGE_HEAD')) {
    requireState(
      current === sync && ref('MERGE_HEAD') === branch(imported) && branch(sync) === branch('main'),
      '正在进行其他合并，已停止。'
    )
  } else {
    requireClean()
  }

  checkRemote('origin', repository)
  if (push) {
    checkRemote('origin', repository, true)
  }
  const sha = fetchRelease(tag)
  run(
    ...fetchArgs,
    'origin',
    'refs/heads/main:refs/remotes/origin/main',
    'refs/heads/vendor/orca:refs/remotes/origin/vendor/orca'
  )
  const remoteMain = ref('refs/remotes/origin/main')
  const remoteVendor = ref('refs/remotes/origin/vendor/orca')
  const oldTag = verifyOriginBaseline(remoteMain, remoteVendor, tag, sha)
  prepareBranches(current, remoteMain, remoteVendor)
  const base = branch('main')
  const previous = branch(vendor)
  if (base !== remoteMain || previous !== remoteVendor) {
    verifyBranchPair(base, previous, '本地')
  }

  if (previous !== remoteVendor) {
    requireState(
      current === 'main' &&
        tag !== oldTag &&
        git('show', '-s', '--format=%P', base) === `${remoteMain} ${previous}`,
      '本地分支与 origin 不一致，请先核对尚未推送的升级。'
    )
    verifySnapshot(previous, tag, sha, vendor, remoteVendor)
    console.log(`本地已同步 ${tag}，无需重复合并。`)
  } else if (tag === oldTag) {
    requireState(current === 'main', '请回到 main 后再检查已同步的版本。')
    console.log(`本地和 origin 的上游基线均为 ${tag}，无需同步。`)
    return
  } else {
    requireState(base === remoteMain, '请先同步 main 与 origin/main 的差异。')
    console.log(`上游变化  ${oldTag} → ${tag}`)
    run('diff', '--stat=100,65,10', previous, sha)
    const snapshot = prepareSnapshot(tag, sha, previous, imported)
    mergeRelease({ tag, base, previous, snapshot, sync, imported, retry })
  }
  if (push) {
    publish(branch('main'), branch(vendor), remoteMain, remoteVendor)
  } else {
    console.log(`已在本地合并，尚未推送。检查后可运行 ${command} ${tag} --push`)
  }
}

try {
  process.env.ORCA_BACKGROUND_LAUNCH = '1'
  syncOrca(process.argv.slice(2).filter((arg) => arg !== '--'))
} catch (error) {
  console.error(`sync:orca  ${error.message}`)
  process.exitCode = 1
}
