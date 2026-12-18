import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DESKTOP_STABLE_TAG } from '../versioning/release-tag-patterns.mjs'
import { compareReleaseTags } from '../versioning/stable-release-tags.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const target = JSON.parse(
  readFileSync(resolve(root, 'src/shared/updater/release-target.json'), 'utf8')
)
export const legacyReleaseTag = target.legacyReleaseTag
export const repository = `${target.owner}/${target.repo}`

export function forkVersion({ GITHUB_REPOSITORY, GITHUB_REF, GITHUB_REF_NAME: tag } = process.env) {
  if (
    GITHUB_REPOSITORY !== repository ||
    GITHUB_REF !== `refs/tags/${tag}` ||
    !DESKTOP_STABLE_TAG.test(tag)
  ) {
    throw new Error(`Expected a stable vX.Y.Z tag in ${repository}`)
  }
  if (tag === legacyReleaseTag) {
    throw new Error(`${tag} belongs to the previous version series`)
  }
  const version = tag.slice(1)
  if (version.split('.').some((part) => Number(part) > 65535)) {
    throw new Error(`Version exceeds Windows file version limits: ${tag}`)
  }
  return version
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const version = forkVersion()
  const path = resolve(root, 'package.json')
  const pkg = JSON.parse(readFileSync(path, 'utf8'))
  if (compareReleaseTags(version, pkg.version) < 0) {
    throw new Error(`Release ${version} is older than package.json ${pkg.version}`)
  }
  // Only the disposable runner checkout changes. CLI, server template and desktop read this before bundling.
  writeFileSync(path, `${JSON.stringify({ ...pkg, version }, null, 2)}\n`)
  console.log(`Building ${repository} v${version}`)
}
