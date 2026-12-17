import { projectYamlPath } from '../../../../shared/workspace-setup/project-yaml-path'
import fs from 'node:fs/promises'
import path from 'node:path'
import { parseOrcaYaml } from '../../../../shared/workspace-setup/orca-yaml'
import { memberWorktreePath } from '../../../../shared/workspace/member-worktree-path'
import { resolveWorktreeIncludePaths } from '../../../git/worktrees/content-paths/worktree-include-file'
import { formatWorktreeIncludeCopyWarning } from '../../../ipc/worktrees/linked-paths/worktree-include-copy-budget'
import {
  createWorktreeCopiedPaths,
  createWorktreeLinkedPaths
} from '../../../ipc/worktrees/linked-paths/worktree-symlinks'

export async function readWorktreeIncludeFromOrcaYaml(
  repoPath: string
): Promise<string[] | undefined> {
  try {
    const raw = await fs.readFile(await projectYamlPath(repoPath), 'utf8')
    return parseOrcaYaml(raw)?.worktree?.include
  } catch {
    return undefined
  }
}

function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const rel = path.relative(rootDir, candidatePath)
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
}

/** Copy untracked files listed in `worktree.include` into a newly created worktree.
 * Never overwrites existing/tracked files, skips symlinks, and rejects traversal outside the repo root. */
export async function copyWorktreeIncludedFiles(
  sourceRepoPath: string,
  checkoutPath: string,
  includePaths: readonly string[] | undefined
): Promise<string[]> {
  if (!includePaths || includePaths.length === 0) {
    return []
  }
  const resolvedSourceRoot = await fs.realpath(sourceRepoPath)
  const resolvedCheckoutRoot = await fs.realpath(checkoutPath)
  const copied: string[] = []

  for (const rawRel of includePaths) {
    const normalized = rawRel.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (
      !normalized ||
      normalized.startsWith('/') ||
      /^[a-zA-Z]:/.test(normalized) ||
      normalized
        .split('/')
        .some((seg) => seg === '' || seg === '.' || seg === '..' || seg === '.git')
    ) {
      continue
    }

    const srcCandidate = path.join(resolvedSourceRoot, ...normalized.split('/'))
    const dstCandidate = path.join(resolvedCheckoutRoot, ...normalized.split('/'))
    if (
      !isPathInsideRoot(resolvedSourceRoot, srcCandidate) ||
      !isPathInsideRoot(resolvedCheckoutRoot, dstCandidate)
    ) {
      continue
    }

    let srcStat: Awaited<ReturnType<typeof fs.lstat>>
    try {
      srcStat = await fs.lstat(srcCandidate)
    } catch {
      continue
    }
    // Skip symlinks and verify resolved realpath stays inside source root (blocks intermediate dir symlinks).
    if (srcStat.isSymbolicLink() || !srcStat.isFile()) {
      continue
    }
    let realSrc: string
    try {
      realSrc = await fs.realpath(srcCandidate)
    } catch {
      continue
    }
    if (!isPathInsideRoot(resolvedSourceRoot, realSrc)) {
      continue
    }

    try {
      await fs.lstat(dstCandidate)
      // Never overwrite an already-tracked or existing file in the checkout.
      continue
    } catch {
      // Destination does not exist yet — safe to copy.
    }

    const dstParent = path.dirname(dstCandidate)
    await fs.mkdir(dstParent, { recursive: true })
    const realDstParent = await fs.realpath(dstParent)
    if (
      realDstParent !== resolvedCheckoutRoot &&
      !isPathInsideRoot(resolvedCheckoutRoot, realDstParent)
    ) {
      continue
    }
    await fs.copyFile(realSrc, dstCandidate)
    copied.push(normalized)
  }

  return copied
}

function skipMissing(error: NodeJS.ErrnoException): null {
  if (error.code === 'ENOENT') {
    return null
  }
  throw error
}

async function shareMemberPaths(
  source: string,
  checkout: string,
  paths: readonly string[]
): Promise<void> {
  const root = await fs.realpath(source)
  const safe: string[] = []
  for (const entry of paths) {
    const relative = memberWorktreePath(entry)
    if (!relative) {
      throw new Error('Shared paths must be relative to the member repository.')
    }
    const from = await fs.realpath(path.join(root, relative)).catch(skipMissing)
    if (!from) {
      continue
    }
    if (!isPathInsideRoot(root, from) || !memberWorktreePath(path.relative(root, from))) {
      throw new Error(`Shared path leaves the member repository: ${relative}`)
    }
    // A tracked symlink in a new branch must never redirect a shared path outside its checkout.
    let parent = checkout
    for (const segment of relative.split('/').slice(0, -1)) {
      parent = path.join(parent, segment)
      const stat = await fs.lstat(parent).catch(skipMissing)
      if (!stat) {
        break
      }
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error(`Invalid parent directory for shared path: ${relative}`)
      }
    }
    safe.push(relative)
  }
  await createWorktreeLinkedPaths(source, checkout, safe)
}

export async function copyCompanionIncludedFiles(
  sourceRepoPath: string,
  checkoutPath: string,
  sharedPaths?: readonly string[]
): Promise<void> {
  if (sharedPaths?.length) {
    await shareMemberPaths(sourceRepoPath, checkoutPath, sharedPaths)
  }
  const worktreeIncludePaths = await resolveWorktreeIncludePaths(sourceRepoPath)
  if (worktreeIncludePaths.length > 0) {
    const skipped = await createWorktreeCopiedPaths(
      sourceRepoPath,
      checkoutPath,
      worktreeIncludePaths
    )
    const warning = formatWorktreeIncludeCopyWarning(skipped)
    if (warning) {
      console.warn(`[worktree-include] ${warning}`)
    }
  }
  await copyWorktreeIncludedFiles(
    sourceRepoPath,
    checkoutPath,
    await readWorktreeIncludeFromOrcaYaml(sourceRepoPath)
  )
}
