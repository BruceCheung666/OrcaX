import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { DESKTOP_STABLE_TAG } from '../versioning/release-tag-patterns.mjs'
import {
  advance,
  branch,
  commits,
  fetchSources,
  git,
  publish,
  ref,
  replay,
  requireClean,
  requireState,
  run,
  verifyProduct
} from './sync-orca-git.mjs'

const usage = 'pnpm sync:orca <main|[v]X.Y.Z> [--push | --abort | --confirm-restored=<sha>]'
const state = git('rev-parse', '--git-path', 'orcax-sync.json')
const latest = git('rev-parse', '--git-path', 'orcax-last-local-sync.json')
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))

function save(file, plan) {
  const next = `${file}.${process.pid}`
  writeFileSync(next, `${JSON.stringify(plan)}\n`, { flag: 'wx' })
  renameSync(next, file)
}

function checkIdle() {
  for (const name of [
    'rebase-merge',
    'rebase-apply',
    'sequencer',
    'MERGE_HEAD',
    'CHERRY_PICK_HEAD',
    'REVERT_HEAD',
    'BISECT_START'
  ]) {
    requireState(
      !existsSync(git('rev-parse', '--git-path', name)),
      '请先通过 git status 查看并完成或中止当前 Git 操作。'
    )
  }
  requireClean()
}

function prepare(target, stable) {
  requireState(git('branch', '--show-current') === 'main', '请从干净的 OrcaX main 开始同步。')
  requireState(!stable || !branch(stable), `${stable} 已存在，不能覆盖维护线。`)
  const before = branch('main')
  verifyProduct(before, before)
  const sources = fetchSources(target)
  const base = git('merge-base', '--all', before, sources.upstream)
  requireState(/^[a-f0-9]{40,64}$/.test(base), '无法识别唯一的上游分叉点。')
  const [first] = commits(base, before)
  requireState(
    JSON.parse(git('show', `${base}:package.json`)).name === 'orca' &&
      JSON.parse(git('show', `${first}:package.json`)).name === 'orcax',
    '无法确认 Orca → OrcaX 的首个扩展提交。请核对上游是否改写历史。'
  )
  const origin = ref('refs/remotes/origin/main')
  // Several local rebases may precede the first publication of the rewritten stack.
  const last = existsSync(latest) ? read(latest) : null
  const leaseBase =
    origin &&
    last?.origin === origin &&
    ref(last.development) &&
    git('merge-base', '--all', last.development, before) === last.development
      ? last.leaseBase
      : before
  const plan = { target, ...sources, base, before, leaseBase, origin, phase: 'development' }
  const backup = `refs/orcax/backups/main/${before}`
  run('update-ref', backup, before)
  writeFileSync(state, `${JSON.stringify(plan)}\n`, { flag: 'wx' })
  console.log(`备份 ${backup}\n上游 main ${base} → ${sources.upstream}`)
  if (stable) {
    console.log(`${target} ${sources.release}`)
  }
  run('switch', '--detach', '--no-overwrite-ignore', before)
  if (base !== sources.upstream) {
    replay(
      'rebase',
      '--no-update-refs',
      '--no-autosquash',
      '--no-autostash',
      '--no-rebase-merges',
      '--no-fork-point',
      '--reapply-cherry-picks',
      '--empty=stop',
      '--onto',
      sources.upstream,
      base
    )
  }
  return plan
}

function changed(base, tip, filter) {
  return git(
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    `--diff-filter=${filter}`,
    base,
    tip,
    '--'
  )
    .split('\0')
    .filter(Boolean)
}

function review(from, oldBase, oldTip, base, tip, confirmed) {
  const previous = commits(oldBase, oldTip)
  const stack = commits(base, tip)
  requireState(
    previous.length === stack.length,
    '扩展提交数量发生变化，请核对上游替代项和被跳过的提交。'
  )
  for (const [index, id] of stack.entries()) {
    if (from === 'release') {
      requireState(
        git('show', '-s', '--format=%B', id).includes(
          `(cherry picked from commit ${previous[index]})`
        ),
        `${id} 缺少对应开发线提交的来源。`
      )
    } else {
      requireState(
        git('show', '-s', '--format=%s', id) === git('show', '-s', '--format=%s', previous[index]),
        `${id} 的提交顺序或主题发生了变化。`
      )
    }
  }
  verifyProduct(oldTip, tip)
  const pushSources = 'config/scripts/release/fork/sync-push-sources.mjs'
  if (existsSync(pushSources)) {
    execFileSync(process.execPath, [pushSources], { stdio: 'inherit' })
  }
  const upstreamPaths = new Set(changed(oldBase, base, 'ACDMRT'))
  const overlap = changed(base, tip, 'ACDMRT').filter((file) => upstreamPaths.has(file))
  const reviewPath = git('rev-parse', '--git-path', `orcax-review-${from}-${tip}.json`)
  const resultChanges = new Set(changed(oldTip, tip, 'ACDMRT'))
  const unchanged = overlap.filter((file) => !resultChanges.has(file))
  const removed = new Set(changed(oldBase, base, 'D'))
  const restored = changed(base, tip, 'A').filter((file) => removed.has(file))
  save(reviewPath, { oldBase, oldTip, base, tip, overlap, unchanged, restored })
  console.log(`双方都改动的路径共 ${overlap.length} 项，请审查 ${reviewPath}`)
  if (unchanged.length) {
    console.warn(
      `上游有改动但最终内容与旧扩展完全相同的路径共 ${unchanged.length} 项，请逐项核对 unchanged。`
    )
  }
  if (restored.length) {
    console.warn('上游已删除或移动，下游重新引入的路径', restored)
    requireState(
      confirmed === tip,
      `先和用户确认这些路径。仅获明确同意后附加 --confirm-restored=${tip}。`
    )
  }
  console.log(
    `审查扩展  git diff --stat ${base} ${tip}\n对照历史  git range-diff ${oldBase}..${oldTip} ${base}..${tip}`
  )
  return stack
}

function finish(plan, stable, receipt, confirmed) {
  const { before, base, upstream, release, target } = plan
  if (plan.phase !== 'ready') {
    requireState(
      branch('main') === before && !git('branch', '--show-current'),
      '同步期间 main 或工作树已切换，请先核对 git status 与备份。'
    )
    if (plan.phase === 'development') {
      const development = ref('HEAD')
      const stack = review('development', base, before, upstream, development, confirmed)
      plan.development = development
      if (stable) {
        run('update-ref', `refs/orcax/backups/rebased/${development}`, development)
        plan.phase = 'release'
        save(state, plan)
        run('switch', '--detach', '--no-overwrite-ignore', release)
        replay('cherry-pick', '-x', ...stack)
      }
    }
    if (stable) {
      plan.stableTip = ref('HEAD')
      review('release', upstream, plan.development, release, plan.stableTip, confirmed)
    }
    checkIdle()
    plan.phase = 'ready'
    save(state, plan)
  }
  if (branch('main') !== plan.development || (stable && branch(stable) !== plan.stableTip)) {
    requireState(
      !git('branch', '--show-current') && ref('HEAD') === (plan.stableTip ?? plan.development),
      '本地待提交结果已改变。'
    )
    advance(plan, stable, plan.stableTip)
  }
  run('switch', '--no-overwrite-ignore', 'main')
  save(receipt, plan)
  save(latest, plan)
  unlinkSync(state)
  console.log(`本地同步完成  main ${plan.development}`)
  if (stable) {
    console.log(`${stable} ${plan.stableTip}`)
  }
  console.log(`请审查 .github/FORK_RELEASE.md 中的清单。未推送 ${target}。`)
}

function sync([version, option, ...extra]) {
  const target = version === 'main' ? version : `v${(version ?? '').replace(/^v/, '')}`
  const confirmed = option?.match(/^--confirm-restored=([0-9a-f]{40,64})$/)?.[1]
  requireState(
    (target === 'main' || DESKTOP_STABLE_TAG.test(target)) &&
      !extra.length &&
      (option === undefined || ['--abort', '--push'].includes(option) || confirmed),
    usage
  )
  const stable = target === 'main' ? null : `release/orca-${target}`
  const receipt = git('rev-parse', '--git-path', `orcax-reviewed-${target}.json`)
  checkIdle()
  const pending = existsSync(state) ? read(state) : null
  requireState(!pending || pending.target === target, `请先处理已有同步 ${pending?.target}。`)
  if (option === '--abort') {
    requireState(
      pending && branch('main') === pending.before,
      '没有可中止的同步，或 main 已经改变。'
    )
    requireState(['', 'main'].includes(git('branch', '--show-current')), '请先返回原工作树。')
    run('switch', '--no-overwrite-ignore', 'main')
    unlinkSync(state)
    return
  }
  if (option === '--push') {
    requireState(
      !pending && existsSync(receipt) && git('branch', '--show-current') === 'main',
      '请在 main 上先完成本地同步和审查。'
    )
    const plan = read(receipt)
    requireState(plan.target === target && plan.phase === 'ready', '本地同步记录不匹配。')
    publish(plan, stable)
    unlinkSync(receipt)
    return
  }
  const plan = pending ?? prepare(target, stable)
  finish(plan, stable, receipt, confirmed)
}

try {
  sync(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  if (existsSync(state)) {
    console.error(
      '完成 Git 操作后重跑同一命令。若要放弃，先用 Git 中止操作，再切回 main 并附加 --abort。'
    )
  }
  process.exitCode = 1
}
