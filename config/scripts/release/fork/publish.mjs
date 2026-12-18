import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import {
  compareReleaseTags,
  selectLatestStableReleaseTag
} from '../versioning/stable-release-tags.mjs'
import { inventory } from './assemble.mjs'
import { forkVersion, legacyReleaseTag, repository } from './fork-version.mjs'

const tag = `v${forkVersion()}`
const repo = `repos/${repository}`
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const marker = `<!-- orca-fork-release ${process.env.GITHUB_RUN_ID} ${commit} -->`

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim()
}

function checkTarget() {
  if (gh('api', `${repo}/commits/refs/tags/${tag}`, '--jq', '.sha') !== commit) {
    throw new Error(`${tag} has moved since checkout`)
  }
  const summaries = gh(
    'api',
    `${repo}/releases?per_page=100`,
    '--paginate',
    '--jq',
    '.[] | {id, tag_name, draft, prerelease} | @json'
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
  const latest = selectLatestStableReleaseTag(
    summaries
      .filter((item) => !item.draft && !item.prerelease && item.tag_name !== legacyReleaseTag)
      .map((item) => item.tag_name)
  )
  if (latest && compareReleaseTags(tag, latest) <= 0) {
    throw new Error(`${tag} must be newer than the published ${latest}`)
  }
  const matching = summaries.filter((item) => item.tag_name === tag)
  if (matching.length > 1 || matching.some((item) => !item.draft)) {
    throw new Error(`Refusing to replace an existing release for ${tag}`)
  }
  if (!matching.length) {
    return null
  }
  const draft = JSON.parse(gh('api', `${repo}/releases/${matching[0].id}`))
  if (!draft.draft || draft.prerelease || !draft.body?.includes(marker)) {
    throw new Error(`Refusing to change another draft for ${tag}`)
  }
  return draft
}

function missingAssets(draft, files) {
  const missing = new Map(files)
  for (const asset of draft.assets) {
    const local = missing.get(asset.name)
    if (
      !local ||
      asset.state !== 'uploaded' ||
      local.size !== asset.size ||
      local.digest !== asset.digest
    ) {
      throw new Error(`Unexpected or mismatched draft asset: ${asset.name}`)
    }
    missing.delete(asset.name)
  }
  return [...missing.keys()]
}

async function publish() {
  const { files, sha256 } = await inventory('release')
  if (
    sha256 !== process.env.VERIFIED_CHECKSUMS ||
    files.get('SHA256SUMS.txt')?.digest !== `sha256:${sha256}`
  ) {
    throw new Error('Release files changed after verification')
  }
  let draft = checkTarget()
  if (!draft) {
    const notes = [
      marker,
      `OrcaX ${tag} · ${commit.slice(0, 12)}`,
      '',
      `本版本由 ${repository} 构建。`,
      '- macOS 临时签名，未经公证。请按芯片架构下载 DMG 手动安装。',
      '- Windows x64 安装包未签名。请下载 orcax-windows-setup.exe 手动安装。',
      '- Linux 桌面版提供 AppImage、DEB 和 RPM。无桌面服务器请使用 orcax-server-linux-*.tar.gz。',
      '',
      '下载后可使用 SHA256SUMS.txt 校验文件。'
    ].join('\n')
    gh(
      'release',
      'create',
      tag,
      '--repo',
      repository,
      '--verify-tag',
      '--draft',
      '--title',
      `OrcaX ${tag}`,
      '--notes',
      notes
    )
    draft = checkTarget()
  }
  if (!draft) {
    throw new Error(`No draft found for ${tag}`)
  }
  // A retry may resume this run's draft, but must never overwrite someone's assets.
  const pending = missingAssets(draft, files)
  if (pending.length) {
    gh(
      'release',
      'upload',
      tag,
      '--repo',
      repository,
      ...pending.map((name) => join('release', name))
    )
  }
  const verified = checkTarget()
  if (verified?.id !== draft.id || missingAssets(verified, files).length) {
    throw new Error('The uploaded draft does not match the verified packages')
  }
  console.log(
    gh(
      'api',
      '--method',
      'PATCH',
      `${repo}/releases/${draft.id}`,
      '-F',
      'draft=false',
      '-f',
      'make_latest=true',
      '--jq',
      '.html_url'
    )
  )
}

if (process.argv[2] === 'check') {
  checkTarget()
} else if (
  process.argv[2] === 'publish' &&
  process.env.GITHUB_ACTIONS === 'true' &&
  process.env.GITHUB_EVENT_NAME === 'push' &&
  process.env.GITHUB_REF_TYPE === 'tag' &&
  process.env.GITHUB_RUN_ID
) {
  await publish()
} else {
  throw new Error('Publishing is restricted to the fork release workflow')
}
