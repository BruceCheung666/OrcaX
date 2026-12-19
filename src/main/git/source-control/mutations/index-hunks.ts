import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  GitIndexHunkFile,
  GitIndexHunkReview,
  GitIndexHunkSelection
} from '../../../../shared/git/diff/git-index-hunks'
import { runWithGitWorktreeOperationLock } from '../../../../shared/git/worktrees/git-worktree-operation-lock'
import { gitExecFileAsync } from '../../command-runner/git-exec-file'
import {
  type GitRuntimeOptions,
  gitOptionsForWorktree
} from '../../command-runner/git-runtime-options'
import { runWithGitReadCacheInvalidation } from '../git-read-cache-invalidation'
import { literalPathspec } from '../git-pathspec'

const MAX_PATCH_BYTES = 512 * 1024
const MAX_PATCH_LINES = 5000
const REGULAR_FILE = /^index [0-9a-f]+\.\.[0-9a-f]+ 100(?:644|755)$/
const HUNK = /^@@ -(\d+)(,\d+)? \+(\d+)(,\d+)? @@/

async function readPatch(
  cwd: string,
  { filePath, area }: GitIndexHunkFile,
  options: GitRuntimeOptions
) {
  const marker = await lstat(join(cwd, '.git'))
  if (
    (!marker.isDirectory() && !marker.isFile()) ||
    !filePath ||
    filePath
      .split('/')
      .some((part) => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
  ) {
    throw new Error('Invalid Git checkout or file path.')
  }
  const spec = literalPathspec(filePath, cwd, options)
  const git = (args: string[]) =>
    gitExecFileAsync(args, {
      ...gitOptionsForWorktree(cwd, options),
      maxBuffer: MAX_PATCH_BYTES,
      optionalLocksDisabled: true
    })
  const tracked = (await git(['ls-files', '--stage', '-z', '--', spec])).stdout
  const entry = /^100(?:644|755) [a-f0-9]+ 0\t([^\0]+)\0$/.exec(tracked)
  if (entry?.[1] !== filePath) {
    throw new Error('Only a single tracked text file can be staged by hunk.')
  }
  const status = (
    await git(['status', '--porcelain=v2', '--branch', '--untracked-files=no', '-z', '--', spec])
  ).stdout
  const patch = (
    await git([
      'diff',
      ...(area === 'staged' ? ['--cached'] : []),
      '--no-color',
      '--no-ext-diff',
      '--no-textconv',
      '--full-index',
      '--no-renames',
      '--no-relative',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      '--unified=3',
      '--inter-hunk-context=0',
      '--',
      spec
    ])
  ).stdout
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([filePath, area, tracked, status, patch]))
    .digest('hex')
  const [header, ...hunks] = patch.split(/(?<=\n)(?=@@ -\d)/)
  const lines = header.split('\n')
  const supported =
    lines.length === 5 &&
    patch.split('\n', MAX_PATCH_LINES + 1).length <= MAX_PATCH_LINES &&
    lines[0].startsWith('diff --git ') &&
    REGULAR_FILE.test(lines[1]) &&
    lines[2].startsWith('--- ') &&
    lines[3].startsWith('+++ ') &&
    !patch.includes('\ndiff ') &&
    !patch.includes('\uFFFD') &&
    !patch.includes('\0') &&
    hunks.every((hunk) => HUNK.test(hunk))
  return { header, fingerprint, hunks: supported ? hunks : [] }
}

export async function reviewGitIndexHunks(
  cwd: string,
  request: GitIndexHunkFile,
  options: GitRuntimeOptions = {}
): Promise<GitIndexHunkReview> {
  const { fingerprint, hunks } = await readPatch(cwd, request, options)
  return { fingerprint, hunks }
}

// Earlier hunks are absent from this patch. Anchor both sides to the reviewed index coordinates.
function isolateHunk(hunk: string, reverse: boolean): string {
  return hunk.replace(HUNK, (_header, left, leftCount = '', right, rightCount = '') => {
    const line = reverse ? right : left
    return `@@ -${line}${leftCount} +${line}${rightCount} @@`
  })
}

export async function applyGitIndexHunk(
  cwd: string,
  selection: GitIndexHunkSelection,
  options: GitRuntimeOptions = {}
): Promise<void> {
  await runWithGitWorktreeOperationLock(cwd, options.signal, async () => {
    const { header, fingerprint, hunks } = await readPatch(cwd, selection, options)
    const hunk = hunks[selection.index]
    if (!hunk || selection.fingerprint !== fingerprint) {
      throw new Error('The branch, index or file changed. Refresh and review this hunk again.')
    }
    const reverse = selection.area === 'staged'
    await runWithGitReadCacheInvalidation(() =>
      gitExecFileAsync(
        ['apply', '--cached', '--whitespace=nowarn', ...(reverse ? ['--reverse'] : []), '-'],
        {
          ...gitOptionsForWorktree(cwd, options),
          stdin: header + isolateHunk(hunk, reverse)
        }
      )
    )
  })
}
